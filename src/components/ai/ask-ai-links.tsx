import { MessageSquareText } from "lucide-react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import type { AskAiLink } from "@/features/ai/ask-ai-questions";
import type { Dictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

// Links only open /chat with the question pre-filled. They are not prefetched
// and never send a model request; only a click on Send or a starter does.

export function AskAiLinks({
  copy,
  links,
  notice,
  testId = "ask-ai-links",
}: {
  copy: Dictionary["askAi"];
  links: readonly AskAiLink[];
  notice?: string;
  testId?: string;
}) {
  if (links.length === 0) return null;
  const headingId = `${testId}-heading`;
  return (
    <section
      aria-labelledby={headingId}
      className="rounded-md border border-primary/20 bg-primary/5 p-4"
      data-testid={testId}
    >
      <h2
        className="flex items-center gap-2 text-sm font-semibold"
        id={headingId}
      >
        <MessageSquareText aria-hidden="true" className="size-4 text-primary" />
        {copy.heading}
      </h2>
      <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
        {copy.description}
      </p>
      {notice ? (
        <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
          {notice}
        </p>
      ) : null}
      <ul className="mt-3 grid gap-2">
        {links.map((link) => (
          <li key={link.href}>
            <Link
              className={cn(
                buttonVariants({ variant: "outline" }),
                "h-auto w-full justify-start py-2 text-left leading-5 whitespace-normal",
              )}
              href={link.href}
              prefetch={false}
            >
              {link.prompt}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One compact link, for a list item that already shows its own facts. */
export function AskAiInlineLink({
  description,
  href,
  label,
}: {
  description: string;
  href: string;
  label: string;
}) {
  return (
    <Link
      className="inline-flex items-center gap-1.5 text-sm text-primary underline-offset-2 hover:underline"
      data-testid="ask-ai-inline-link"
      href={href}
      prefetch={false}
    >
      <MessageSquareText aria-hidden="true" className="size-4 shrink-0" />
      {label}
      <span className="sr-only">{description}</span>
    </Link>
  );
}
