export type TicketLink = "part-of-ticket" | "closes-ticket";

const TICKET_LABEL = /^(part-of-ticket|closes-ticket):([1-9]\d*)$/;

export const ticketLabel = (link: TicketLink, ticket: number): string => `${link}:${ticket}`;

export function ticketsLabelled(labels: string[], link: TicketLink): number[] {
  return labels.flatMap((label) => {
    const found = TICKET_LABEL.exec(label);
    return found?.[1] === link ? [Number(found[2])] : [];
  });
}

export const looksLikeTicketLabel = (label: string): boolean =>
  /^(part-of-ticket|closes-ticket):/i.test(label);
