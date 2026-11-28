import { useEffect } from "react";

type SeoOptions = {
  title: string;
  description?: string;
  image?: string;
  type?: "website" | "product";
  jsonLd?: Record<string, unknown> | null;
};

function upsertMeta(attrName: "name" | "property", attrValue: string, content: string) {
  let tag = document.querySelector<HTMLMetaElement>(`meta[${attrName}="${attrValue}"]`);
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(attrName, attrValue);
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
}

const DYNAMIC_JSONLD_ID = "sole-dynamic-jsonld";

export function usePageSeo({ title, description, image, type = "website", jsonLd }: SeoOptions) {
  useEffect(() => {
    if (title) {
      document.title = title;
      upsertMeta("property", "og:title", title);
    }
    if (description) {
      upsertMeta("name", "description", description);
      upsertMeta("property", "og:description", description);
    }
    if (image && !image.startsWith("data:")) {
      const absolute =
        image.startsWith("http://") || image.startsWith("https://")
          ? image
          : `${window.location.origin}${image.startsWith("/") ? "" : "/"}${image}`;
      upsertMeta("property", "og:image", absolute);
    }
    upsertMeta("property", "og:type", type);

    let scriptEl = document.getElementById(DYNAMIC_JSONLD_ID) as HTMLScriptElement | null;
    if (jsonLd) {
      if (!scriptEl) {
        scriptEl = document.createElement("script");
        scriptEl.id = DYNAMIC_JSONLD_ID;
        scriptEl.type = "application/ld+json";
        document.head.appendChild(scriptEl);
      }
      scriptEl.textContent = JSON.stringify(jsonLd);
    } else if (scriptEl) {
      scriptEl.remove();
    }

    return () => {
      if (jsonLd) {
        const current = document.getElementById(DYNAMIC_JSONLD_ID);
        if (current) current.remove();
      }
    };
  }, [title, description, image, type, jsonLd]);
}
