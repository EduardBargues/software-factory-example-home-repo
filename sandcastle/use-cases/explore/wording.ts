export const inline = (text: string): string =>
  text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/@(?=[A-Za-z0-9-])/g, "@\u200b");

export const plainLine = (text: string): string =>
  text.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();

export const codeList = (items: readonly string[]): string =>
  items.map((item) => `\`${item}\``).join(", ");

export const bullets = (items: readonly string[]): string =>
  items.length ? items.map((item) => `- ${inline(item)}`).join("\n") : "None.";
