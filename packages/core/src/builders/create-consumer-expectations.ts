import { CONSUMER_SCHEMA_URL } from "../contracts/schemas.js";
import type { ConsumerExpectations, ConsumerRequirement } from "../contracts/types.js";

export interface CreateConsumerExpectationsInput {
  $schema?: string;
  schemaVersion?: string;
  consumer: ConsumerExpectations["consumer"];
  protocolProfile: string;
  contextProfile: string;
  requires: readonly ConsumerRequirement[];
}

export function createConsumerExpectations(
  input: CreateConsumerExpectationsInput,
): ConsumerExpectations {
  return {
    $schema: input.$schema ?? CONSUMER_SCHEMA_URL,
    schemaVersion: input.schemaVersion ?? "1.0.0",
    consumer: { ...input.consumer },
    protocolProfile: input.protocolProfile,
    contextProfile: input.contextProfile,
    requires: input.requires.map((requirement) => ({
      ...requirement,
      ...(requirement.expectedParameters !== undefined
        ? { expectedParameters: { ...requirement.expectedParameters } }
        : {}),
      ...(requirement.expectedReturns !== undefined
        ? { expectedReturns: { ...requirement.expectedReturns } }
        : {}),
    })),
  };
}
