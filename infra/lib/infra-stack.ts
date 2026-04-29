import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as lambdaNode from "aws-cdk-lib/aws-lambda-nodejs";
import * as apigateway from "@aws-cdk/aws-apigatewayv2-alpha";
import * as integrations from "@aws-cdk/aws-apigatewayv2-integrations-alpha";
import * as iam from "aws-cdk-lib/aws-iam";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as path from "path";

export class VintageFinderStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // ─── Resource Tags ────────────────────────────────────────────────────────
    // Cloud governance: every resource is tagged for cost attribution and filtering
    cdk.Tags.of(this).add("Project", "VintageFinder");
    cdk.Tags.of(this).add("Environment", "production");
    cdk.Tags.of(this).add("Team", "engineering");
    cdk.Tags.of(this).add("CostCenter", "demo");

    // ─── SSM Parameter Store ──────────────────────────────────────────────────
    // Secrets live in SSM — Lambdas fetch at runtime, never baked into env vars
    const ssmArn = (name: string) =>
      `arn:aws:ssm:${this.region}:${this.account}:parameter${name}`;

    // ─── Search Lambda ────────────────────────────────────────────────────────
    const rootDir = path.join(__dirname, "../..");
    const depsLockFilePath = path.join(rootDir, "package-lock.json");

    const searchFn = new lambdaNode.NodejsFunction(this, "SearchFn", {
      entry: path.join(rootDir, "src/lambdas/search.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: cdk.Duration.seconds(30),
      memorySize: 512,
      depsLockFilePath,
      tracing: lambda.Tracing.ACTIVE,
      bundling: {
        minify: true,
        forceDockerBundling: false,
        externalModules: ["@aws-sdk/*"],
      },
      environment: {
        NODE_ENV: "production",
        EBAY_MARKETPLACE_ID: "EBAY_US",
        POWERTOOLS_SERVICE_NAME: "vintage-finder",
        POWERTOOLS_METRICS_NAMESPACE: "VintageFinder",
      },
    });

    // ─── Taxonomy Lambda ──────────────────────────────────────────────────────
    const taxonomyFn = new lambdaNode.NodejsFunction(this, "TaxonomyFn", {
      entry: path.join(rootDir, "src/lambdas/taxonomy.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      depsLockFilePath,
      tracing: lambda.Tracing.ACTIVE,
      bundling: { minify: true, forceDockerBundling: false, externalModules: ["@aws-sdk/*"] },
      environment: {
        NODE_ENV: "production",
        EBAY_MARKETPLACE_ID: "EBAY_US",
        POWERTOOLS_SERVICE_NAME: "vintage-finder",
        POWERTOOLS_METRICS_NAMESPACE: "VintageFinder",
      },
    });



    // ─── Track Lambda ─────────────────────────────────────────────────────────
    const trackFn = new lambdaNode.NodejsFunction(this, "TrackFn", {
      entry: path.join(rootDir, "src/lambdas/track.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: cdk.Duration.seconds(5),
      memorySize: 128,
      depsLockFilePath,
      tracing: lambda.Tracing.ACTIVE,
      bundling: { minify: true, forceDockerBundling: false, externalModules: ["@aws-sdk/*"] },
      environment: {
        POWERTOOLS_SERVICE_NAME: "vintage-finder",
        POWERTOOLS_METRICS_NAMESPACE: "VintageFinder",
      },
    });

    // ─── Parse-Search Lambda ──────────────────────────────────────────────────
    const parseSearchFn = new lambdaNode.NodejsFunction(this, "ParseSearchFn", {
      entry: path.join(rootDir, "src/lambdas/parse-search.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      depsLockFilePath,
      tracing: lambda.Tracing.ACTIVE,
      bundling: { minify: true, forceDockerBundling: false, externalModules: ["@aws-sdk/*"] },
      environment: {
        POWERTOOLS_SERVICE_NAME: "vintage-finder",
        POWERTOOLS_METRICS_NAMESPACE: "VintageFinder",
      },
    });

    // ─── Least-Privilege IAM ──────────────────────────────────────────────────
    // Each Lambda only gets access to the exact SSM params it needs — no shared role
    searchFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ["ssm:GetParameter"],
      resources: [
        ssmArn("/vintagefinder/ebay-client-id"),
        ssmArn("/vintagefinder/ebay-client-secret"),
        ssmArn("/vintagefinder/anthropic-api-key"),
      ],
    }));

    taxonomyFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ["ssm:GetParameter"],
      resources: [
        ssmArn("/vintagefinder/ebay-client-id"),
        ssmArn("/vintagefinder/ebay-client-secret"),
      ],
    }));

    parseSearchFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ["ssm:GetParameter"],
      resources: [ssmArn("/vintagefinder/anthropic-api-key")],
    }));

    // ─── API Gateway ──────────────────────────────────────────────────────────
    const api = new apigateway.HttpApi(this, "VintageFinderApi", {
      apiName: "vintage-finder-api",
      corsPreflight: {
        allowOrigins: ["*"],
        allowMethods: [apigateway.CorsHttpMethod.GET, apigateway.CorsHttpMethod.POST],
        allowHeaders: ["Content-Type"],
      },
    });

    api.addRoutes({
      path: "/search",
      methods: [apigateway.HttpMethod.GET],
      integration: new integrations.HttpLambdaIntegration("SearchIntegration", searchFn),
    });

    api.addRoutes({
      path: "/taxonomy",
      methods: [apigateway.HttpMethod.GET],
      integration: new integrations.HttpLambdaIntegration("TaxonomyIntegration", taxonomyFn),
    });

    api.addRoutes({
      path: "/parse-search",
      methods: [apigateway.HttpMethod.POST],
      integration: new integrations.HttpLambdaIntegration("ParseSearchIntegration", parseSearchFn),
    });

    api.addRoutes({
      path: "/track",
      methods: [apigateway.HttpMethod.GET],
      integration: new integrations.HttpLambdaIntegration("TrackIntegration", trackFn),
    });

    // ─── S3 + CloudFront (Frontend) ───────────────────────────────────────────
    const siteBucket = new s3.Bucket(this, "SiteBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
    });

    const distribution = new cloudfront.Distribution(this, "SiteDistribution", {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      defaultRootObject: "index.html",
      errorResponses: [
        { httpStatus: 404, responseHttpStatus: 200, responsePagePath: "/index.html" },
      ],
    });

    new s3deploy.BucketDeployment(this, "SiteDeploy", {
      sources: [s3deploy.Source.asset(path.join(rootDir, "out"))],
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ["/*"],
    });

    // ─── CloudWatch Dashboard ─────────────────────────────────────────────────
    const dashboard = new cloudwatch.Dashboard(this, "VintageFinderDashboard", {
      dashboardName: "VintageFinder",
    });

    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: "Search — Invocations & Errors",
        left: [
          new cloudwatch.Metric({ namespace: "AWS/Lambda", metricName: "Invocations", dimensionsMap: { FunctionName: searchFn.functionName }, statistic: "Sum", period: cdk.Duration.minutes(1) }),
        ],
        right: [
          new cloudwatch.Metric({ namespace: "AWS/Lambda", metricName: "Errors", dimensionsMap: { FunctionName: searchFn.functionName }, statistic: "Sum", period: cdk.Duration.minutes(1), color: "#d62728" }),
        ],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: "Search — P50 / P99 Duration (ms)",
        left: [
          new cloudwatch.Metric({ namespace: "AWS/Lambda", metricName: "Duration", dimensionsMap: { FunctionName: searchFn.functionName }, statistic: "p50", period: cdk.Duration.minutes(1), label: "p50" }),
          new cloudwatch.Metric({ namespace: "AWS/Lambda", metricName: "Duration", dimensionsMap: { FunctionName: searchFn.functionName }, statistic: "p99", period: cdk.Duration.minutes(1), label: "p99", color: "#ff7f0e" }),
        ],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: "Search Success / Error Rate",
        left: [
          new cloudwatch.Metric({ namespace: "VintageFinder", metricName: "SearchSuccess", dimensionsMap: { service: "search" }, statistic: "Sum", period: cdk.Duration.minutes(1), color: "#2ca02c" }),
          new cloudwatch.Metric({ namespace: "VintageFinder", metricName: "SearchError", dimensionsMap: { service: "search" }, statistic: "Sum", period: cdk.Duration.minutes(1), color: "#d62728" }),
        ],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: "Search — Avg Results Returned",
        left: [
          new cloudwatch.Metric({ namespace: "VintageFinder", metricName: "ResultCount", dimensionsMap: { service: "search" }, statistic: "Average", period: cdk.Duration.minutes(1), color: "#1f77b4" }),
        ],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: "Taxonomy — Invocations",
        left: [
          new cloudwatch.Metric({ namespace: "AWS/Lambda", metricName: "Invocations", dimensionsMap: { FunctionName: taxonomyFn.functionName }, statistic: "Sum", period: cdk.Duration.minutes(1), color: "#9467bd" }),
        ],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: "CloudFront — Requests",
        left: [
          new cloudwatch.Metric({ namespace: "AWS/CloudFront", metricName: "Requests", dimensionsMap: { DistributionId: distribution.distributionId, Region: "Global" }, statistic: "Sum", period: cdk.Duration.minutes(5), region: "us-east-1", color: "#17becf" }),
        ],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: "API Gateway — 4xx / 5xx Errors",
        left: [
          new cloudwatch.Metric({ namespace: "AWS/ApiGateway", metricName: "4xx", dimensionsMap: { ApiId: api.apiId }, statistic: "Sum", period: cdk.Duration.minutes(1), label: "4xx", color: "#ff7f0e" }),
          new cloudwatch.Metric({ namespace: "AWS/ApiGateway", metricName: "5xx", dimensionsMap: { ApiId: api.apiId }, statistic: "Sum", period: cdk.Duration.minutes(1), label: "5xx", color: "#d62728" }),
        ],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: "Item Clicks",
        left: [
          new cloudwatch.Metric({ namespace: "VintageFinder", metricName: "ItemClick", dimensionsMap: { service: "track" }, statistic: "Sum", period: cdk.Duration.minutes(1), color: "#9467bd" }),
        ],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: "Search — Concurrent Executions",
        left: [
          new cloudwatch.Metric({ namespace: "AWS/Lambda", metricName: "ConcurrentExecutions", dimensionsMap: { FunctionName: searchFn.functionName }, statistic: "Maximum", period: cdk.Duration.minutes(1), color: "#8c564b" }),
        ],
        width: 12,
      }),
    );

    // ─── Outputs ──────────────────────────────────────────────────────────────
    new cdk.CfnOutput(this, "ApiUrl", {
      value: api.apiEndpoint,
      description: "API Gateway endpoint",
    });

    new cdk.CfnOutput(this, "CloudFrontUrl", {
      value: `https://${distribution.distributionDomainName}`,
      description: "Frontend CloudFront URL",
    });
  }
}
