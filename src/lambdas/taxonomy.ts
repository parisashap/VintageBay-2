import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { SSMClient, GetParameterCommand } from "@aws-sdk/client-ssm";
import { Logger } from "@aws-lambda-powertools/logger";
import { getTaxonomyChildren } from "../../lib/ebay";

const logger = new Logger({ serviceName: "vintage-finder", logLevel: "INFO" });
const ssm = new SSMClient({});

async function loadSecrets() {
  const [clientId, clientSecret] = await Promise.all([
    ssm.send(new GetParameterCommand({ Name: "/vintagefinder/ebay-client-id", WithDecryption: true })),
    ssm.send(new GetParameterCommand({ Name: "/vintagefinder/ebay-client-secret", WithDecryption: true })),
  ]);
  process.env.EBAY_CLIENT_ID = clientId.Parameter?.Value ?? "";
  process.env.EBAY_CLIENT_SECRET = clientSecret.Parameter?.Value ?? "";
}

let secretsLoaded = false;
const DEPLOY_VERSION = "2";

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  logger.appendKeys({ requestId: event.requestContext?.requestId, v: DEPLOY_VERSION });

  if (!secretsLoaded) {
    await loadSecrets();
    secretsLoaded = true;
  }

  const parentId = event.queryStringParameters?.parentId ?? "11450";
  logger.info("Taxonomy request", { parentId });

  try {
    const categories = await getTaxonomyChildren(parentId);
    return {
      statusCode: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=3600",
      },
      body: JSON.stringify(categories),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Taxonomy fetch failed";
    logger.error("Taxonomy failed", { error: message });
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ error: message }),
    };
  }
}
