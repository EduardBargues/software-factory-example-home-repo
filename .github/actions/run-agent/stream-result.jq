[inputs | fromjson? | select(type == "object" and .type == "result")]
| last
| if . == null then error("claude -p emitted no result event")
  elif $structured then (.structured_output // error("claude -p returned no structured output")) | tojson
  else .result // "" end
