"use client"

/**
 * Bildspelet på Kom igång (v79): samma animerade kort som PT-introt – boka pass,
 * kost och progress, chatt och video med PT:n – som byter själva.
 */
import { motion } from "framer-motion"
import * as React from "react"

import { EASE } from "@/components/flow/motion"
import { Slideshow, type Slide } from "@/components/flow/slideshow"
import { ChatVisual, MarginVisual, PaymentVisual, ProgressVisual, ScheduleVisual } from "@/components/flow/visuals"

const SLIDES: Slide[] = [
  {
    id: "book",
    title: "Boka pass med din PT",
    text: "Boka och flytta pass direkt i appen – din PT ser det på en gång.",
    visual: (a) => <ScheduleVisual active={a} badge="Pass bokat" />,
  },
  {
    id: "progress",
    title: "Program, kost och progress",
    text: "Allt på ett ställe, med ett kalorimål som följer dig.",
    visual: (a) => <ProgressVisual active={a} />,
  },
  {
    id: "coach",
    title: "Nära din coach",
    text: "Chatt och videosamtal med din PT – utan att byta app.",
    visual: (a) => <ChatVisual active={a} />,
  },
]

/** v88: PT-panelen visar PT:ns vardag i stället (samma kort som PT-introt). */
const PT_SLIDES: Slide[] = [
  {
    id: "pt-schedule",
    title: "Fyll ditt schema",
    text: "Bli synlig för nya klienter och håll pass och kost på ett ställe.",
    visual: (a) => <ScheduleVisual active={a} badge="Ny bokning" />,
  },
  {
    id: "pt-pay",
    title: "Betalt utan krångel",
    text: "Kortbetalning via Stripe och friskvårdskvitton – helt automatiskt.",
    visual: (a) => <PaymentVisual active={a} paid="Betald" receipt="Friskvårdskvitto" />,
  },
  {
    id: "pt-margin",
    title: "Full koll på marginalen",
    text: "Bygg egna coaching- och friskvårdspaket på en minut.",
    visual: (a) => <MarginVisual active={a} label="Du får" />,
  },
]

export function StartSlideshow({ audience = "client", compact = false }: { audience?: "client" | "pt"; compact?: boolean }) {
  const [index, setIndex] = React.useState(0)
  return (
    <div className="relative" data-testid="start-slideshow">
      <motion.div
        aria-hidden
        className="pointer-events-none absolute inset-x-[-2rem] -top-24 -z-10 h-[130%]"
        animate={{ background: `radial-gradient(60% 55% at ${20 + index * 30}% 35%, rgba(132,204,22,0.16), transparent 70%)` }}
        transition={{ duration: 0.9, ease: EASE }}
      />
      <Slideshow
        slides={audience === "pt" ? PT_SLIDES : SLIDES}
        ariaLabel="Det här är Coavira"
        slideLabel={(n, total) => `Kort ${n} av ${total}`}
        titleAs="h2"
        // Korta skärmar (t.ex. iPhone SE): lägre bildyta och lite mindre kort, så att knapparna ryms.
        visualClassName={
          compact
            ? "h-44 [&>*]:scale-[0.86] [@media(max-height:720px)]:h-32 [@media(max-height:720px)]:[&>*]:scale-[0.66]"
            : "h-60 [@media(max-height:720px)]:h-36 [@media(max-height:720px)]:[&>*]:scale-[0.7]"
        }
        titleClassName={compact ? "text-xl leading-tight" : "text-2xl leading-tight [@media(max-height:720px)]:text-xl"}
        textClassName={compact ? "text-sm" : "text-[0.95rem] [@media(max-height:720px)]:text-sm"}
        testIdPrefix={audience === "pt" ? "start-pt" : "start"}
        onIndexChange={setIndex}
      />
    </div>
  )
}
