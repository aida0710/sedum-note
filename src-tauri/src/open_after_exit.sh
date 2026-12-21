# PID が $1 のプロセスが終わるのを待ってから、$2 の .app を開く（src/relaunch.rs が /bin/sh に渡す）。
# 開けなければ、$3 の実行ファイルを直接起動する。
pid=$1
bundle=$2
executable=$3

# 0.05 秒ごとに見て、10 秒（200 回）で待つのをやめて開く。古いプロセスが終われずに残っても、
# 更新したアプリが開かないままにはしない。
checks_left=200
while [ "$checks_left" -gt 0 ] && kill -0 "$pid" 2>/dev/null; do
  sleep 0.05
  checks_left=$((checks_left - 1))
done

# -n が無いと、古いプロセスがまだ動いていると macOS が見なしたときに、それを前に出そうとするだけで、新しく起動しない。
/usr/bin/open -n "$bundle" || exec "$executable"
