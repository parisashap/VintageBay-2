import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { SSMClient, GetParameterCommand } from "@aws-sdk/client-ssm";
import { Logger } from "@aws-lambda-powertools/logger";
import { Tracer } from "@aws-lambda-powertools/tracer";
import { parseSearchDescription } from "../../lib/claude";

const logger = new Logger({ serviceName: "vintage-finder", logLevel: "INFO" });
const tracer = new Tracer({ serviceName: "vintage-finder" });
const ssm = tracer.captureAWSv3Client(new SSMClient({}));

let secretsLoaded = false;

async function loadSecrets() {
  const param = await ssm.send(new GetParameterCommand({ Name: "/vintagefinder/anthropic-api-key", WithDecryption: true }));
  process.env.ANTHROPIC_API_KEY = param.Parameter?.Value ?? "";
}

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  if (!secretsLoaded) {
    await loadSecrets();
    secretsLoaded = true;
  }

  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
  };

  try {
    const body = JSON.parse(event.body ?? "{}") as { description?: string };
    const description = body.description?.trim();
    if (!description) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: "description is required" }) };
    }

    logger.info("Parsing search description", { description });
    const result = await parseSearchDescription(description);
    logger.info("Parse complete", { keyword: result.keyword });

    return { statusCode: 200, headers, body: JSON.stringify(result) };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Parse failed";
    logger.error("Parse failed", { error: message });
    return { statusCode: 500, headers, body: JSON.stringify({ error: message }) };
  }
}
