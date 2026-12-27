import { useEffect, useRef } from "react";

type TurnstileClient = Window & {
  turnstile?: {
    render: (container: HTMLElement, config: { sitekey: string; action: string; theme: "auto"; size: "normal" | "compact" }) => string;
    remove: (widgetId: string) => void;
  };
};

export function BloomVerification({ siteKey }: { siteKey?: string }) {
  const placeholder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = placeholder.current;
    if (!element || !siteKey) return;
    const client = window as TurnstileClient;
    const render = () => {
      if (element.dataset.turnstileWidget || !client.turnstile) return;
      element.dataset.turnstileWidget = client.turnstile.render(element, {
        sitekey: siteKey, action: "turnstile-spin-v1", theme: "auto",
        size: element.clientWidth < 300 ? "compact" : "normal",
      });
    };
    window.addEventListener("dealer-turnstile-ready", render);
    render();
    return () => {
      window.removeEventListener("dealer-turnstile-ready", render);
      const widget = element.dataset.turnstileWidget;
      if (widget) client.turnstile?.remove(widget);
      delete element.dataset.turnstileWidget;
    };
  }, [siteKey]);
  return <div ref={placeholder} />;
}
