const LINKS = ["part-of-ticket", "closes-ticket"] as const;

export type TicketLink = (typeof LINKS)[number];

export type LinkedTicket = { link: TicketLink; ticket: number };

const TICKET_LABEL = new RegExp(`^(${LINKS.join("|")}):([1-9]\\d*)$`);

const LOOKS_LIKE_A_TICKET_LABEL = new RegExp(`^(${LINKS.join("|")}):`, "i");

export const ticketLabel = (link: TicketLink, ticket: number): string => `${link}:${ticket}`;

export function ticketOf(label: string): LinkedTicket | undefined {
  const found = TICKET_LABEL.exec(label);
  return found ? { link: found[1] as TicketLink, ticket: Number(found[2]) } : undefined;
}

export const ticketsLabelled = (labels: string[], link: TicketLink): number[] =>
  labels.flatMap((label) => {
    const found = ticketOf(label);
    return found?.link === link ? [found.ticket] : [];
  });

export const looksLikeTicketLabel = (label: string): boolean =>
  LOOKS_LIKE_A_TICKET_LABEL.test(label);
