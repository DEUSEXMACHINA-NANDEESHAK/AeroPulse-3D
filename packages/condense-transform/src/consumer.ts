// ============================================================================
// @aeropulse/condense-transform — Kafka consumer stub
// AeroPulse 3D — Configure 2026
// ============================================================================

import { Kafka, logLevel } from "kafkajs";

const brokers = (process.env.KAFKA_BROKERS || "").split(",").map((s) => s.trim());

export const kafka = new Kafka({
  clientId: "aeropulse-condense-transform",
  brokers,
  ssl: process.env.SSL_ENABLED === "true",
  sasl:
    process.env.SASL_MECHANISM && process.env.KAFKA_USERNAME && process.env.KAFKA_PASSWORD
      ? {
          mechanism: process.env.SASL_MECHANISM as any,
          username: process.env.KAFKA_USERNAME,
          password: process.env.KAFKA_PASSWORD,
        }
      : undefined,
  logLevel: logLevel.INFO,
});

export const consumer = kafka.consumer({
  groupId: process.env.CONSUMER_GROUP || "aeropulse-transform-default",
});

export const producer = kafka.producer();
