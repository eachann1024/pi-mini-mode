"""Parse the review artifact written by run.sh.

run.sh already validated Codex output against schema.json and wrote exactly one
JSON object, so this only needs json.loads plus a basic shape check. Job
outputs are not used for this payload: callers pass the raw artifact text.

A parse failure reports only counts and the missing field name. It must not
include any of the review text.
"""

import json

VERDICT_FIELD = "merge_recommendation"


def _failure(text, reason):
    byte_length = len(text.encode("utf-8"))
    line_count = len(text.splitlines())
    return (
        f"审核结果解析失败（{reason}）。"
        f"字节数={byte_length}，行数={line_count}，需要字段={VERDICT_FIELD}"
    )


def load_last_verdict(text):
    """Return the review object. Raises ValueError without quoting the text."""
    if isinstance(text, bytes):
        text = text.decode("utf-8", errors="replace")
    text = str(text).lstrip("\ufeff").strip()
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        raise ValueError(_failure(text, "不是单个合法 JSON")) from None
    if not isinstance(data, dict) or VERDICT_FIELD not in data:
        raise ValueError(_failure(text, "缺少审核结论字段"))
    return data
