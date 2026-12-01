"use client";
import * as React from "react";
import { Tooltip as T } from "radix-ui";
import { Info } from "lucide-react";

export function Hint({ children, label }: { children?: React.ReactNode; label: React.ReactNode }) {
  return (
    <T.Provider delayDuration={150}>
      <T.Root>
        <T.Trigger asChild>
          {children ?? (
            <button type="button" className="inline-flex text-muted-foreground hover:text-foreground" aria-label="More information">
              <Info className="size-3.5" />
            </button>
          )}
        </T.Trigger>
        <T.Portal>
          <T.Content sideOffset={6} className="z-50 max-w-xs rounded-md bg-foreground px-3 py-1.5 text-xs text-background shadow-md animate-in fade-in-0">
            {label}
          </T.Content>
        </T.Portal>
      </T.Root>
    </T.Provider>
  );
}
