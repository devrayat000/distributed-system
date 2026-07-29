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

const (
	eventStream = "erp:events"
	consumerGrp = "finance"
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
		log.Printf("[finance-service] failed to publish %s: %v", eventType, err)
		return
	}
	log.Printf("[finance-service] published %s", eventType)
}

// enqueueJob posts to jobs-service's internal API.
//
// This is what replaced the hibiken/asynq producer. Asynq wrote a job in its
// own Redis format while the Python side consumed with arq, so the PDF task
// was written and never read by anything. Go has no BullMQ client, so job
// creation goes over HTTP to the service that does.
func (s *server) enqueueJob(queue string, payload map[string]any) {
	body, err := json.Marshal(map[string]any{"payload": payload})
	if err != nil {
		log.Printf("[finance-service] could not encode job payload: %v", err)
		return
	}

	url := s.cfg.jobsServiceURL + "/internal/queues/" + queue + "/jobs"
	req, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		log.Printf("[finance-service] could not build job request: %v", err)
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Token", s.cfg.internalToken)

	resp, err := (&http.Client{Timeout: 5 * time.Second}).Do(req)
	if err != nil {
		log.Printf("[finance-service] could not enqueue %s: %v", queue, err)
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		log.Printf("[finance-service] enqueue %s returned %d", queue, resp.StatusCode)
	}
}

// consumeEvents drafts an invoice when an order is fulfilled.
//
// Entries are acked unconditionally: createInvoiceFromOrder is idempotent via
// uq_fin_invoices_order, and an unacked entry would replay forever.
func (s *server) consumeEvents(ctx context.Context) {
	if err := s.rdb.XGroupCreateMkStream(ctx, eventStream, consumerGrp, "0").Err(); err != nil &&
		err.Error() != "BUSYGROUP Consumer Group name already exists" {
		log.Printf("[finance-service] could not create consumer group: %v", err)
	}

	consumer := "finance-" + randSuffix()
	log.Printf("[finance-service] consuming %s as %s/%s", eventStream, consumerGrp, consumer)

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
				log.Printf("[finance-service] stream read failed: %v", err)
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

	if str("eventType") == "order.fulfilled" {
		amount, _ := strconv.ParseFloat(str("totalAmount"), 64)
		s.createInvoiceFromOrder(org, str("orderId"), amount)
	}
}
