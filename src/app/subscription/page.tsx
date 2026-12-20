import React from "react";
import { SubscriptionConfigurator } from "@/components/subscription/SubscriptionConfigurator";
import { getPublicSubscriptionConfig } from "@/modules/settings/subscription.service";

export const dynamic = "force-dynamic";

export default async function SubscriptionPage() {
  const initialConfig = await getPublicSubscriptionConfig();

  return (
    <SubscriptionConfigurator variant="portal" initialConfig={initialConfig} />
  );
}
