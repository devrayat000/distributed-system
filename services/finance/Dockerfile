FROM golang:1.22-alpine AS builder

WORKDIR /app

COPY go.mod ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o finance-service .

FROM alpine:latest

WORKDIR /app
COPY --from=builder /app/finance-service .

EXPOSE 3003
CMD ["./finance-service"]
