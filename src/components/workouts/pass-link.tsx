"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import type * as React from "react"

import { passHref, passLinkClick } from "@/lib/offline-pass"

/** Länk till ett pass som fungerar även utan nät (v96, se src/lib/offline-pass.ts). */
export function PassLink({ id, ...props }: { id: string } & Omit<React.ComponentProps<typeof Link>, "href">) {
  const router = useRouter()
  const offline = passLinkClick(router, id)
  return (
    <Link
      href={passHref(id)}
      {...props}
      onClick={(e) => {
        props.onClick?.(e)
        if (!e.defaultPrevented) offline(e)
      }}
    />
  )
}
