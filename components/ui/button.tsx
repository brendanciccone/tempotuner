import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "key inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold cursor-pointer select-none disabled:pointer-events-none",
  {
    variants: {
      variant: {
        default: "",
        dark: "key-dark",
      },
      size: {
        // 44px is the smallest comfortable target for a finger.
        default: "h-11 px-5 text-base",
        icon: "h-11 w-11 text-2xl leading-none",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = "button", ...props }, ref) => (
    <button ref={ref} type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  ),
)
Button.displayName = "Button"

export { Button }
