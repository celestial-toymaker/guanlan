#!/bin/zsh -f
set -eu
unsetopt BG_NICE
cd "${0:A:h}"
function guanlan_hide_keys() {
  unset OPENAI_API_KEY DEEPSEEK_API_KEY GEMINI_API_KEY ANTHROPIC_API_KEY OPENROUTER_API_KEY GUANLAN_COMPAT_API_KEY
}
if [[ ! -x runtime/bin/python3.11 ]]; then
  export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.pyenv/shims:$PATH"
fi
URL='http://127.0.0.1:4399/'
function guanlan_ready() {
  local answer
  answer=$(guanlan_hide_keys && /usr/bin/curl --disable --noproxy '*' --silent --fail --max-time 2 "${URL}api/gpt-status") || return 1
  [[ "$answer" == *'"version":"GL-J'* ]]
}
if guanlan_ready; then
  guanlan_hide_keys
  /usr/bin/open "$URL"
  exit 0
fi
(
  guanlan_hide_keys
  for i in {1..300}; do
    if guanlan_ready; then
      /usr/bin/open "$URL"
      exit 0
    fi
    sleep 1
  done
) &
echo '观澜将在浏览器中打开。此窗口运行本机服务，关闭窗口将暂停每日更新。'
exec ./run.sh
