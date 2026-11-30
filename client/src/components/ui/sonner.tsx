import { Toaster as Sonner, type ToasterProps } from "sonner";
import { useTheme } from "@/contexts/ThemeContext";

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      dir="rtl"
      className="toaster group"
      offset="calc(env(safe-area-inset-top, 0px) + 76px)"
      mobileOffset={{
        top: "calc(env(safe-area-inset-top, 0px) + 74px)",
        left: "14px",
        right: "14px",
      }}
      toastOptions={{
        classNames: {
          toast:
            "rounded-2xl border border-primary/30 bg-card text-foreground shadow-[0_12px_36px_rgba(0,0,0,0.55)] font-medium text-sm",
          title: "font-bold text-foreground",
          description: "text-muted-foreground text-xs",
        },
      }}
      style={
        {
          "--normal-bg": "var(--card)",
          "--normal-text": "var(--foreground)",
          "--normal-border": "var(--border)",
          zIndex: 99999,
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
