FROM docker.io/library/golang:1.22-alpine AS builder

WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o inventory-service .

FROM docker.io/library/alpine:3.20

# wget backs the compose healthcheck.
RUN apk add --no-cache ca-certificates

WORKDIR /app
COPY --from=builder /app/inventory-service .

EXPOSE 3002
CMD ["./inventory-service"]
