def redact: gsub("sk-ant-[A-Za-z0-9_-]*"; "<redacted>");
def clip($n): if length > $n then .[:$n] + "…" else . end;
def oneline($n): tostring | gsub("\\s+"; " ") | clip($n);
def lines($mark; $indent): clip(2000) | split("\n") | map(select(test("\\S"))) | map($indent + $mark + " " + .) | .[];
def brief:
  if type != "object" then tostring
  elif .skill then .skill
  elif .command then .command
  elif .pattern then .pattern + (if .path then " in " + .path else "" end)
  elif .file_path then .file_path
  elif .notebook_path then .notebook_path
  elif .url then .url
  elif .query then .query
  elif .subagent_type or .description then [.subagent_type, .description] | map(select(.)) | join(": ")
  else tojson end;
def blocks: (.message.content // []) | if type == "array" then .[] else empty end;
def indent: if .parent_tool_use_id then "  │ " else "" end;
def seconds: if . then (. / 1000 | floor | tostring) + "s" else "?" end;
def cost: if . then "$" + (. * 10000 | round / 10000 | tostring) else "?" end;

foreach (inputs | fromjson? | select(type == "object")) as $e ({tools: {}};
  .event = $e
  | .tools += ([$e | select(.type == "assistant") | blocks | select(.type == "tool_use" and (.id | type) == "string") | {(.id): .name}] | add // {});
  .tools as $tools
  | .event
  | indent as $in
  | ((.type // "?") | tostring) as $type
  | try (
      if .type == "system" and .subtype == "init" then
        "■ start: model \(.model // "?"), tools \((.tools // []) | join(" ") | oneline(300))"
      elif .type == "assistant" then
        blocks
        | if .type == "text" then .text | lines("·"; $in)
          elif .type == "thinking" then .thinking | lines("…"; $in)
          elif .type == "tool_use" then "\($in)→ \(.name)(\(.input | brief | oneline(200)))"
          else empty end
      elif .type == "user" then
        blocks | select(.type == "tool_result")
        | "\($in)← \($tools[.tool_use_id] // "tool") \(if .is_error then "error" else "ok" end)"
      elif .type == "result" then
        "■ done: \(.subtype // "?")\(if .is_error then " (error)" else "" end), \(.num_turns // "?") turns, \(.duration_ms | seconds), cost \(.total_cost_usd | cost)"
      else empty end
    ) catch "\($in)⚠ unreadable \($type) event"
  | redact
)
