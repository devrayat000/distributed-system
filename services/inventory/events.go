package main

import (
	"bytes"
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/redis/go-redis/v9"
)

// Events (Redis Streams) carry facts between services; jobs (BullMQ) carry
// long-running work. Go has no BullMQ client, so this service reads the stream
// directly and hands job creation to jobs-service over HTTP -- which is what
// replaced the old asynq producer whose format no consumer could read.
const (
	eventStream = "erp:events"
	consumerGrp = "inventory"
)

func (s *server) publish(eventType string, fields map[string]string) {
	values := map[string]any{"eventType": eventType}
	for k, v := range fields {
		values[k] = v
	}

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()

	if err := s.rdb.XAdd(ctx, &redis.XAddArgs{
		Stream: eventStream,
		Values: values,
	}).Err(); err != nil {
		// A dropped event must not fail the write the user just made.
		log.Printf("[inventory-service] failed to publish %s: %v", eventType, err)
		return
	}
	log.Printf("[inventory-service] published %s", eventType)
}

// enqueueJob posts to jobs-service's internal API, the only path from Go onto
// BullMQ.
func (s *server) enqueueJob(queue string, payload map[string]any) {
	body, err := json.Marshal(map[string]any{"payload": payload})
	if err != nil {
		log.Printf("[inventory-service] could not encode job payload: %v", err)
		return
	}

	url := s.cfg.jobsServiceURL + "/internal/queues/" + queue + "/jobs"
	req, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		log.Printf("[inventory-service] could not build job request: %v", err)
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Token", s.cfg.internalToken)

	resp, err := (&http.Client{Timeout: 5 * time.Second}).Do(req)
	if err != nil {
		log.Printf("[inventory-service] could not enqueue %s: %v", queue, err)
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		log.Printf("[inventory-service] enqueue %s returned %d", queue, resp.StatusCode)
	}
}

// -----------------------------------------------------------------------------
// Consumer
// -----------------------------------------------------------------------------

// consumeEvents turns a won deal into a sales order.
//
// A consumer group means a redelivered entry is normal, not exceptional, so
// createOrderFromDeal is written to be idempotent and the entry is acked
// either way -- an unacked entry would otherwise be replayed forever.
func (s *server) consumeEvents(ctx context.Context) {
	if err := s.rdb.XGroupCreateMkStream(ctx, eventStream, consumerGrp, "0").Err(); err != nil &&
		err.Error() != "BUSYGROUP Consumer Group name already exists" {
		log.Printf("[inventory-service] could not create consumer group: %v", err)
	}

	consumer := "inventory-" + randSuffix()
	log.Printf("[inventory-service] consuming %s as %s/%s", eventStream, consumerGrp, consumer)

	for {
		select {
		case <-ctx.Done():
			return
		default:
		}

		streams, err := s.rdb.XReadGroup(ctx, &redis.XReadGroupArgs{
			Group:    consumerGrp,
			Consumer: consumer,
			Streams:  []string{eventStream, ">"},
			Count:    10,
			Block:    2 * time.Second,
		}).Result()

		if err != nil {
			if err != redis.Nil && ctx.Err() == nil {
				log.Printf("[inventory-service] stream read failed: %v", err)
				time.Sleep(time.Second)
			}
			continue
		}

		for _, stream := range streams {
			for _, msg := range stream.Messages {
				s.handleEvent(msg.Values)
				s.rdb.XAck(ctx, eventStream, consumerGrp, msg.ID)
			}
		}
	}
}

func (s *server) handleEvent(values map[string]any) {
	str := func(key string) string {
		v, _ := values[key].(string)
		return v
	}

	org := str("organizationId")
	if org == "" {
		return
	}

	switch str("eventType") {
	case "deal.closed_won":
		amount, _ := strconv.ParseFloat(str("amount"), 64)
		s.createOrderFromDeal(org, str("dealId"), str("accountId"), str("title"), amount)

	case "quote.accepted":
		amount, _ := strconv.ParseFloat(str("total"), 64)
		// A quote accepted against a deal already produced an order when the
		// deal closed; only free-standing quotes need one here.
		if str("dealId") == "" {
			s.createOrderFromDeal(org, "", str("accountId"), "Quote "+str("quoteNumber"), amount)
		}
	}
}
