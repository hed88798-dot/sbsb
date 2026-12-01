#!/bin/bash
# 双击这个文件启动工作台（Mac）
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
echo ""
echo "  企业成片工作台 · 正在启动…"
echo ""
if ! command -v node >/dev/null 2>&1; then
  echo "  没找到 Node.js。请先到 https://nodejs.org 下载安装 LTS 版本，装好后再双击本文件。"
  open "https://nodejs.org/zh-cn/download"
  read -p "  按回车键关闭…"; exit 1
fi
if [ ! -x /opt/homebrew/opt/ffmpeg-full/bin/ffmpeg ] && ! (command -v ffmpeg >/dev/null 2>&1 && ffmpeg -hide_banner -filters 2>/dev/null | grep -q " subtitles "); then
  echo "  没找到带字幕功能的 FFmpeg（合成视频要用）。"
  if command -v brew >/dev/null 2>&1; then
    echo "  正在用 Homebrew 安装 ffmpeg-full，需要几分钟…"
    brew install ffmpeg-full
  else
    echo "  请打开「终端」，粘贴下面这行回车，安装 Homebrew 后再双击本文件："
    echo ""
    echo '  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
    echo ""
    read -p "  按回车键关闭…"; exit 1
  fi
fi
( sleep 1.5; open "http://localhost:8686" ) &
node server.js
read -p "  工作台已停止，按回车键关闭…"
