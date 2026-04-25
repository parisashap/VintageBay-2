#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { VintageFinderStack } from "../lib/infra-stack";

const app = new cdk.App();
new VintageFinderStack(app, "VintageFinderStack", {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION },
});
