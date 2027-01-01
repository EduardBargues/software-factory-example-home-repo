export const LOCATION = /`([^`]+):(\d+)(?:-(\d+))?`/;

const SEPARATOR = /(?:\s*[,;/&]\s*|\s+)(?:and\s+)?/;
export const LOCATIONS = new RegExp(
  `^(${LOCATION.source}(?:${SEPARATOR.source}${LOCATION.source})*)(.*)$`,
);
