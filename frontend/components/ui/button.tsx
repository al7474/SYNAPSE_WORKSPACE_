import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const buttonBase =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50";

const buttonVariants = cva("", {
  variants: {
    variant: {
      default: `${buttonBase} bg-primary text-primary-foreground hover:bg-primary/90`,
      secondary: `${buttonBase} bg-secondary text-secondary-foreground hover:bg-secondary/80`,
      outline: `${buttonBase} border border-border bg-background hover:bg-accent hover:text-accent-foreground`,
      ghost: `${buttonBase} hover:bg-accent hover:text-accent-foreground`,
      destructive: `${buttonBase} bg-destructive text-destructive-foreground hover:bg-destructive/90`,
      unstyled: "",
    },
    size: {
      default: "h-9 px-4 py-2",
      sm: "h-8 rounded-md px-3 text-xs",
      lg: "h-10 rounded-md px-8",
      icon: "h-9 w-9",
      none: "",
    },
  },
  defaultVariants: {
    variant: "default",
    size: "default",
  },
});

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    const resolvedSize = variant === "unstyled" ? "none" : size;

    return (
      <button
        className={cn(buttonVariants({ variant, size: resolvedSize }), "motion-control", className)}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };