import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-full text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 select-none cursor-pointer",
  {
    variants: {
      variant: {
        primary:
          "bg-primary text-primary-foreground hover:opacity-90 active:opacity-85",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-gray-200 active:bg-gray-250",
        outline:
          "border border-border-strong bg-card text-foreground hover:bg-surface-subtle active:bg-surface shadow-2xs",
        ghost:
          "border border-transparent text-foreground/80 hover:border-border hover:text-foreground hover:bg-secondary/85 active:bg-secondary",
        destructive:
          "bg-danger text-danger-foreground hover:opacity-90 active:opacity-85",
        link:
          "rounded-none px-0 text-accent underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-8 px-3.5 text-xs gap-1.5",
        md: "h-10 px-5 text-sm gap-2",
        lg: "h-11 px-6 text-sm gap-2",
        xl: "h-12 px-7 text-base gap-2.5",
        icon: "h-9 w-9 p-0",
        "icon-sm": "h-8 w-8 p-0",
        nav: "h-9 px-4 text-sm gap-1.5",
      },
    },
    defaultVariants: {
      variant: "secondary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
