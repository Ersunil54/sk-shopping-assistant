
import type { LoaderFunctionArgs, HeadersFunction } from "react-router";
import { useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import { boundary } from "@shopify/shopify-app-react-router/server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);

  const response = await admin.graphql(`
    query ShoppingAssistantDashboard {
      shop {
        name
        myshopifyDomain
        currencyCode
      }
      productsCount {
        count
      }
    }
  `);

  const result = await response.json();

if (!result.data?.shop) {
  throw new Response("Unable to load Shopify dashboard data", {
    status: 500,
  });
}

  return {
    shop: result.data.shop,
    productsCount: result.data.productsCount.count,
    appName: "SK Shopping Assistant",
    shopDomain: session.shop,
  };
};

export default function Index() {
  const { shop, productsCount, shopDomain, appName } =
    useLoaderData<typeof loader>();

  return (
    <s-page heading="AI Shopping Assistant">
      <s-section>
        <s-box
          padding="large"
          borderRadius="large"
          background="subdued"
        >
          <s-stack direction="block" gap="base">
            <s-badge color="strong">Shopify store connected</s-badge>
            <s-heading>Welcome to {appName}</s-heading>
            <s-paragraph>
              Turn your Shopify storefront into an AI-powered shopping
              experience. Help customers discover products, compare options,
              and shop through natural conversations.
            </s-paragraph>
            <s-text>{shopDomain}</s-text>
          </s-stack>
        </s-box>
      </s-section>

      <s-section heading="Store overview">
        <s-grid gridTemplateColumns="repeat(2, minmax(0, 1fr))" gap="base">
          <s-grid-item>
            <s-box padding="base" borderWidth="base" borderRadius="base">
              <s-stack direction="block" gap="small">
                <s-text color="subdued">Total products</s-text>
                <s-heading>{productsCount}</s-heading>
                <s-text color="subdued">Shopify catalogue</s-text>
              </s-stack>
            </s-box>
          </s-grid-item>

          <s-grid-item>
            <s-box padding="base" borderWidth="base" borderRadius="base">
              <s-stack direction="block" gap="small">
                <s-text color="subdued">AI assistant</s-text>
                <s-heading>Coming next</s-heading>
                <s-badge color="base">Integration pending</s-badge>
              </s-stack>
            </s-box>
          </s-grid-item>
        </s-grid>
      </s-section>

      <s-section heading="AI Shopping Assistant">
        <s-stack direction="block" gap="base">
          <s-paragraph>
            Your assistant will help customers find the right products using
            natural language and personalized recommendations.
          </s-paragraph>

          <s-box padding="base" borderWidth="base" borderRadius="base">
            <s-stack direction="block" gap="small">
              <s-heading>Product discovery</s-heading>
              <s-text color="subdued">
                Search products by name, price, category, and customer needs.
              </s-text>
              <s-badge color="base">In development</s-badge>
            </s-stack>
          </s-box>

          <s-box padding="base" borderWidth="base" borderRadius="base">
            <s-stack direction="block" gap="small">
              <s-heading>AI recommendations</s-heading>
              <s-text color="subdued">
                Recommend suitable products based on customer conversations.
              </s-text>
              <s-badge color="base">In development</s-badge>
            </s-stack>
          </s-box>

          <s-box padding="base" borderWidth="base" borderRadius="base">
            <s-stack direction="block" gap="small">
              <s-heading>Shopping cart integration</s-heading>
              <s-text color="subdued">
                Let customers add recommended products to their cart.
              </s-text>
              <s-badge color="base">In development</s-badge>
            </s-stack>
          </s-box>
        </s-stack>
      </s-section>

      <s-section heading="Store information">
        <s-stack direction="block" gap="small">
          <s-text>Store name: {shop.name}</s-text>
          <s-text>Domain: {shop.myshopifyDomain}</s-text>
          <s-text>Currency: {shop.currencyCode}</s-text>
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
