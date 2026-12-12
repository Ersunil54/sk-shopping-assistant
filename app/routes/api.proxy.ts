
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";

import { authenticate } from "../shopify.server";

const PRODUCT_FIELDS = `
  id
  title
  handle
  description
  featuredImage {
    url
    altText
  }
  variants(first: 10) {
    nodes {
      id
      title
      price
      availableForSale
    }
  }
`;

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

function formatProducts(products: any[]) {
  return products.map((product) => ({
    id: product.id,
    title: product.title,
    handle: product.handle,
    description: product.description ?? "",
    image: product.featuredImage?.url ?? null,
    imageAlt: product.featuredImage?.altText ?? product.title,
    variants: product.variants?.nodes ?? [],
  }));
}

// GET /apps/ai-shopping-assistant
// Loads suggestions from the actual Shopify catalogue.
export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const { admin, session } =
      await authenticate.public.appProxy(request);

    if (!admin || !session) {
      return json(
        {
          success: false,
          message: "Shopify store session not found.",
        },
        401,
      );
    }

    const response = await admin.graphql(`#graphql
      query AssistantStoreSuggestions {
        collections(first: 30, sortKey: TITLE) {
          nodes {
            title
            handle
            productsCount {
              count
            }
          }
        }

        products(first: 100, query: "status:ACTIVE") {
          nodes {
            productType
            totalInventory
            tracksInventory
            variants(first: 10) {
              nodes {
                availableForSale
              }
            }
          }
        }
      }
    `);

    const result = (await response.json()) as {
      data?: any;
      errors?: Array<{
        message: string;
      }>;
    };

    if (result.errors?.length || !result.data) {
      console.error("Suggestions GraphQL error:", result.errors);

      return json(
        {
          success: false,
          message: "Unable to load the store catalogue.",
          errors: result.errors?.map(
            (error: { message: string }) => error.message,
          ),
        },
        500,
      );
    }

    const collections = result.data.collections?.nodes ?? [];
    const products = result.data.products?.nodes ?? [];

    const suggestions: Array<{
      label: string;
      message: string;
      type: "collection" | "category" | "inventory";
      value: string;
    }> = [];

    // Real Shopify collections
    for (const collection of collections) {
      if (collection.productsCount.count > 0) {
        suggestions.push({
          label: collection.title,
          message: `Show me products in ${collection.title}`,
          type: "collection",
          value: collection.handle,
        });
      }
    }

    // Products that can currently be purchased
    const availableProducts = products.filter((product: any) => {
      const hasAvailableVariant =
        product.variants?.nodes?.some(
          (variant: any) => variant.availableForSale,
        );

      const inventoryAvailable =
        !product.tracksInventory || product.totalInventory > 0;

      return inventoryAvailable && hasAvailableVariant;
    });

    // Real Shopify product types
    const productTypes = [
      ...new Set<string>(
        availableProducts
          .map((product: any) =>
            String(product.productType ?? "").trim(),
          )
          .filter(Boolean),
      ),
    ];

    for (const type of productTypes) {
      suggestions.push({
        label: type,
        message: `Show me ${type} products`,
        type: "category",
        value: type,
      });
    }

    if (availableProducts.length > 0) {
      suggestions.push({
        label: "Available products",
        message: "Show me products that are in stock",
        type: "inventory",
        value: "in_stock",
      });
    }

    return json({
      success: true,
      shop: session.shop,
      suggestions: suggestions.slice(0, 12),
      inventory: {
        availableProductsInSample: availableProducts.length,
        totalProductsChecked: products.length,
      },
    });
  } catch (error) {
    console.error("Store suggestions loader error:", error);

    return json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unable to load store suggestions.",
      },
      500,
    );
  }
}

// POST /apps/ai-shopping-assistant
// Searches products by collection, category, inventory or normal text.
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json(
      { success: false, message: "Method not allowed." },
      405,
    );
  }

  try {
    const { admin, session } =
      await authenticate.public.appProxy(request);

    if (!admin || !session) {
      return json(
        {
          success: false,
          message: "Shopify store session not found.",
        },
        401,
      );
    }

    let body: {
      message?: string;
      type?: string;
      value?: string;
    };

    try {
      body = await request.json();
    } catch {
      return json(
        { success: false, message: "Invalid JSON request." },
        400,
      );
    }

    const message = String(body.message ?? "").trim();
    const type = String(body.type ?? "text");
    const value = String(body.value ?? "").trim();

    if ((!message && !value) || message.length > 200) {
      return json(
        {
          success: false,
          message: "Enter a search term (maximum 200 characters).",
        },
        400,
      );
    }

    let products: any[] = [];

    // COLLECTION SEARCH
    if (type === "collection") {
      // Only accept a Shopify handle, not an arbitrary search query.
      if (!/^[a-z0-9][a-z0-9-]*$/i.test(value)) {
        return json(
          {
            success: false,
            message: "Invalid Shopify collection handle.",
          },
          400,
        );
      }

      const response = await admin.graphql(
        `#graphql
        query ProductsInCollection($searchTerm: String!) {
          collections(first: 1, query: $searchTerm) {
            nodes {
              title
              products(first: 8) {
                nodes {
                  ${PRODUCT_FIELDS}
                }
              }
            }
          }
        }`,
        {
          variables: {
            searchTerm: `handle:${value}`,
          },
        },
      );

      const result = (await response.json()) as {
        data?: any;
        errors?: Array<{
          message: string;
        }>;
      };

      if (result.errors?.length) {
        throw new Error(result.errors[0].message);
      }

      products =
        result.data?.collections?.nodes?.[0]?.products?.nodes ?? [];
    }

    // PRODUCT CATEGORY SEARCH
    else if (type === "category") {
      if (!value || value.length > 100) {
        return json(
          { success: false, message: "Invalid product category." },
          400,
        );
      }

      const response = await admin.graphql(
        `#graphql
        query ProductsByType($searchTerm: String!) {
          products(first: 8, query: $searchTerm) {
            nodes {
              ${PRODUCT_FIELDS}
            }
          }
        }`,
        {
          variables: {
            searchTerm: `product_type:${JSON.stringify(value)} AND status:ACTIVE`,
          },
        },
      );

      const result = (await response.json()) as {
        data?: any;
        errors?: Array<{
          message: string;
        }>;
      };

      if (result.errors?.length) {
        throw new Error(result.errors[0].message);
      }

      products = result.data?.products?.nodes ?? [];
    }

    // AVAILABLE INVENTORY SEARCH
    else if (type === "inventory") {
      const response = await admin.graphql(`#graphql
        query AvailableStoreProducts {
          products(first: 100, query: "status:ACTIVE") {
            nodes {
              ${PRODUCT_FIELDS}
              totalInventory
              tracksInventory
            }
          }
        }
      `);

      const result = (await response.json()) as {
        data?: any;
        errors?: Array<{
          message: string;
        }>;
      };

      if (result.errors?.length) {
        throw new Error(result.errors[0].message);
      }

      products = (result.data?.products?.nodes ?? [])
        .filter((product: any) => {
          const inventoryAvailable =
            !product.tracksInventory || product.totalInventory > 0;

          const hasAvailableVariant =
            product.variants?.nodes?.some(
              (variant: any) => variant.availableForSale,
            );

          return inventoryAvailable && hasAvailableVariant;
        })
        .slice(0, 8);
    }


    // NORMAL TEXT SEARCH WITH NATURAL-LANGUAGE CLEANUP
    else {
      // Remove conversational filler words.
      const stopWords = new Set([
        "i", "me", "my", "need", "want", "looking",
        "for", "please", "show", "find", "get",
        "give", "some", "a", "an", "the", "to",
        "do", "you", "have", "can", "could",
        "product", "products", "buy", "purchase"
      ]);

      const searchWords = message
        .toLowerCase()
        .replace(/[^\w\s-]/g, " ")
        .split(/\s+/)
        .filter((word) => word && !stopWords.has(word));

      const cleanSearch = searchWords.join(" ").trim();

      if (!cleanSearch) {
        return json({
          success: false,
          message: "Please tell me which product you are looking for."
        }, 400);
      }

      // First attempt: search the cleaned customer request.
      const response = await admin.graphql(
        `#graphql
        query SearchProducts($first: Int!, $searchTerm: String!) {
          products(
            first: $first,
            query: $searchTerm,
            sortKey: RELEVANCE
          ) {
            nodes {
              ${PRODUCT_FIELDS}
            }
          }
        }`,
        {
          variables: {
            first: 12,
            searchTerm: `${cleanSearch} AND status:ACTIVE`,
          },
        },
      );

      const result = (await response.json()) as {
        data?: any;
        errors?: Array<{ message: string }>;
      };

      if (result.errors?.length) {
        throw new Error(result.errors[0].message);
      }

      products = result.data?.products?.nodes ?? [];

      // Second attempt: search individual meaningful terms
      // against the active catalogue if the first search is empty.
      if (products.length === 0) {
        const fallbackResponse = await admin.graphql(`#graphql
          query FallbackProductSearch {
            products(first: 100, query: "status:ACTIVE") {
              nodes {
                ${PRODUCT_FIELDS}
                productType
              }
            }
          }
        `);

        const fallbackResult =
          (await fallbackResponse.json()) as {
            data?: any;
            errors?: Array<{ message: string }>;
          };

        if (fallbackResult.errors?.length) {
          throw new Error(fallbackResult.errors[0].message);
        }

        const catalogue =
          fallbackResult.data?.products?.nodes ?? [];

        products = catalogue
          .map((product: any) => {
            const searchableText = [
              product.title,
              product.description,
              product.productType,
              product.handle
            ]
              .join(" ")
              .toLowerCase();

            const matchedWords = searchWords.filter((word) =>
              searchableText.includes(word)
            );

            return {
              product,
              score: matchedWords.length
            };
          })
          .filter((item: any) => item.score > 0)
          .sort((a: any, b: any) => b.score - a.score)
          .slice(0, 8)
          .map((item: any) => item.product);
      }
    }


    const formattedProducts = formatProducts(products);

    return json({
      success: true,
      shop: session.shop,
      count: formattedProducts.length,
      products: formattedProducts,
    });
  } catch (error) {
    console.error("Shopping assistant product search error:", error);

    return json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Product search failed.",
      },
      500,
    );
  }
}