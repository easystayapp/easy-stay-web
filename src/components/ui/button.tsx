import * as React from "react"
import Link from "@/components/ui/link"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slot } from "radix-ui"
import { Spinner } from "@/components/ui/spinner"

/**
 * The sizes under 40px keep their look and take a taller touch area on touch screens: an invisible
 * ::after that reaches 40px high, and 4px out on each side (half the usual 8px gap, so two buttons
 * side by side never cover each other). `relative` gives way to a position passed in className.
 */
const touchArea = "relative pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:content-['']"

/**
 * shadcn/ui Button extended with the EasyStay variants from the UI kit:
 * Coral Deep primary, outline, WhatsApp green, blush "soft", ink "dark",
 * coral CTA and plain text links. Sizes follow the design's 40/50/54px.
 */
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap no-underline transition-[color,background-color,border-color,box-shadow,opacity,scale] duration-150 ease-standard outline-none select-none motion-reduce:active:scale-100! focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-55 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px]",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-brand-dark hover:text-primary-foreground",
        primary: "bg-primary text-primary-foreground hover:bg-brand-dark hover:text-primary-foreground",
        outline: "border-[1.5px] border-primary bg-white text-primary hover:bg-blush hover:text-brand-dark",
        whatsapp: "bg-chat text-white hover:bg-ok hover:text-white",
        neutral: "border-[1.5px] border-border bg-white text-foreground hover:border-input hover:text-foreground",
        secondary: "bg-secondary text-secondary-foreground hover:bg-blush-2 hover:text-secondary-foreground",
        soft: "bg-secondary text-secondary-foreground hover:bg-blush-2 hover:text-secondary-foreground",
        dark: "bg-ink text-white hover:bg-black hover:text-white",
        coral: "bg-coral text-ink hover:bg-[#ff6a7d] hover:text-ink",
        ghost: "text-foreground hover:bg-muted hover:text-foreground",
        destructive: "bg-destructive/10 text-destructive hover:bg-destructive/20",
        text: "bg-transparent px-0! text-brand-dark hover:text-primary active:scale-100!",
        link: "text-primary underline-offset-4 hover:underline active:scale-100!",
      },
      size: {
        default: "h-[50px] gap-2 rounded-[14px] px-5 text-[15px] font-bold active:scale-[0.98]",
        md: "h-[50px] gap-2 rounded-[14px] px-5 text-[15px] font-bold active:scale-[0.98]",
        lg: "h-[54px] gap-2 rounded-[14px] px-6 text-[15px] font-extrabold active:scale-[0.98]",
        sm: "h-10 gap-1.5 rounded-[10px] px-3.5 text-[13px] font-bold active:scale-[0.97]",
        xs: `h-7 gap-1 rounded-lg px-2 text-xs font-semibold active:scale-[0.96] ${touchArea} pointer-coarse:after:-inset-y-1.5`,
        icon: "size-11 rounded-[14px] active:scale-[0.94]",
        "icon-xs": `size-6 rounded-md [&_svg:not([class*='size-'])]:size-3 active:scale-[0.92] ${touchArea} pointer-coarse:after:-inset-y-2`,
        "icon-sm": `size-8 rounded-lg active:scale-[0.94] ${touchArea} pointer-coarse:after:-inset-y-1`,
        "icon-lg": "size-12 rounded-[14px] active:scale-[0.94]",
      },
      block: { true: "w-full", false: "" },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
      block: false,
    },
  }
)

type ButtonVariantProps = VariantProps<typeof buttonVariants>
export type ButtonVariant = NonNullable<ButtonVariantProps["variant"]>
export type ButtonSize = NonNullable<ButtonVariantProps["size"]>

function Button({
  className,
  variant,
  size,
  block,
  asChild = false,
  loading = false,
  disabled,
  children,
  type,
  ...props
}: React.ComponentProps<"button"> &
  ButtonVariantProps & {
    asChild?: boolean
    loading?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      type={asChild ? undefined : (type ?? "button")}
      disabled={asChild ? undefined : disabled || loading}
      aria-busy={loading || undefined}
      className={cn(buttonVariants({ variant, size, block, className }))}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {loading && <Spinner className="size-[18px]" aria-hidden />}
          {children}
        </>
      )}
    </Comp>
  )
}

/** A Next.js link styled as a button. */
function ButtonLink({
  className,
  variant,
  size,
  block,
  ...props
}: React.ComponentProps<typeof Link> & ButtonVariantProps) {
  return <Link data-slot="button" className={cn(buttonVariants({ variant, size, block, className }))} {...props} />
}

/** Class string for elements that can't use <Button> (e.g. external <a>). */
function buttonClass(variant?: ButtonVariant, size?: ButtonSize, extra?: string) {
  return cn(buttonVariants({ variant, size }), extra)
}

export { Button, ButtonLink, buttonClass, buttonVariants }
