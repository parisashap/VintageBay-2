import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { SSMClient, GetParameterCommand } from "@aws-sdk/client-ssm";
import { Logger } from "@aws-lambda-powertools/logger";
import { Tracer } from "@aws-lambda-powertools/tracer";
import { Metrics, MetricUnit } from "@aws-lambda-powertools/metrics";
import { searchEbay } from "../../lib/ebay";

const logger = new Logger({ serviceName: "vintage-finder", logLevel: "INFO" });
const tracer = new Tracer({ serviceName: "vintage-finder" });
const metrics = new Metrics({ namespace: "VintageFinder", serviceName: "search" });

const ssm = tracer.captureAWSv3Client(new SSMClient({}));

async function loadSecrets() {
  const [clientId, clientSecret, anthropicKey] = await Promise.all([
    ssm.send(new GetParameterCommand({ Name: "/vintagefinder/ebay-client-id", WithDecryption: true })),
    ssm.send(new GetParameterCommand({ Name: "/vintagefinder/ebay-client-secret", WithDecryption: true })),
    ssm.send(new GetParameterCommand({ Name: "/vintagefinder/anthropic-api-key", WithDecryption: true })),
  ]);
  process.env.EBAY_CLIENT_ID = clientId.Parameter?.Value ?? "";
  process.env.EBAY_CLIENT_SECRET = clientSecret.Parameter?.Value ?? "";
  process.env.ANTHROPIC_API_KEY = anthropicKey.Parameter?.Value ?? "";
}

let secretsLoaded = false;
const DEPLOY_VERSION = "5";

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  logger.appendKeys({ requestId: event.requestContext?.requestId, v: DEPLOY_VERSION });

  if (!secretsLoaded) {
    await loadSecrets();
    secretsLoaded = true;
  }

  const q = event.queryStringParameters ?? {};

  if (q.warmup === "true") {
    return { statusCode: 200, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }, body: '{"warmup":true}' };
  }

  logger.info("Search request", { keyword: q.keyword, brand: q.brand, era: q.era, sortBy: q.sortBy });

  const segment = tracer.getSegment();
  const subsegment = segment?.addNewSubsegment("ebay-search");

  try {
    const data = await searchEbay({
      keyword: q.keyword ?? "",
      brand: q.brand,
      gender: q.gender as "men" | "women" | undefined,
      categoryId: q.categoryId,
      size: q.size,
      color: q.color,
      material: q.material,
      era: q.era as "70s" | "80s" | "90s" | "y2k" | "2000s" | "2000" | undefined,
      sortBy: q.sortBy as "best_match" | "price_low" | "price_high" | "newest" | undefined,
      strictness: q.strictness as "relaxed" | "balanced" | "strict" | undefined,
      excludeTerms: q.excludeTerms?.split(",").map((t) => t.trim()).filter(Boolean),
      minPrice: q.minPrice ? Number(q.minPrice) : undefined,
      maxPrice: q.maxPrice ? Number(q.maxPrice) : undefined,
      condition: q.condition as "new" | "used" | "preowned" | undefined,
      limit: q.limit ? Number(q.limit) : 24,
      offset: q.offset ? Number(q.offset) : 0,
    });

    subsegment?.close();

    metrics.addMetric("SearchSuccess", MetricUnit.Count, 1);
    metrics.addMetric("ResultCount", MetricUnit.Count, data.total);
    metrics.publishStoredMetrics();

    logger.info("Search complete", { total: data.total, returned: data.items.length });

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify(data),
    };
  } catch (err) {
    subsegment?.addError(err as Error);
    subsegment?.close();

    metrics.addMetric("SearchError", MetricUnit.Count, 1);
    metrics.publishStoredMetrics();

    const message = err instanceof Error ? err.message : "Search failed";
    logger.error("Search failed", { error: message });

    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ error: message }),
    };
  }
}
