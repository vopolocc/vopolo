#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
MiniMax 批量翻唱脚本 - Python 版本
使用 mmx-cli 工具
歌词统一使用占位符
"""

import os
import subprocess
import time
from pathlib import Path

# 配置
SOURCE_DIR = r"D:\AI music\Faye"
OUTPUT_DIR = r"D:\AI music\Faye_Cover"
PROMPT = "钢琴伴奏，清晰旋律，温柔抒情"
MODEL = "music-cover"
LYRICS = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

# 创建输出目录
os.makedirs(OUTPUT_DIR, exist_ok=True)

# 获取所有 mp3 文件
mp3_files = list(Path(SOURCE_DIR).glob("*.mp3"))

if not mp3_files:
    print("未找到 mp3 文件！")
    exit(1)

print("=" * 60)
print("MiniMax 批量翻唱工具")
print("=" * 60)
print(f"源目录: {SOURCE_DIR}")
print(f"输出目录: {OUTPUT_DIR}")
print(f"风格: {PROMPT}")
print(f"模型: {MODEL}")
print(f"歌词: 统一占位符 ({len(LYRICS)} 字符)")
print(f"找到 {len(mp3_files)} 首歌曲\n")

success_count = 0
fail_count = 0
skip_count = 0

for idx, mp3_file in enumerate(mp3_files, 1):
    song_name = mp3_file.stem
    output_file = os.path.join(OUTPUT_DIR, f"{song_name}_cover.mp3")
    
    print(f"\n{'='*60}")
    print(f"[{idx}/{len(mp3_files)}] 处理: {song_name}")
    print(f"{'='*60}")
    
    # 检查是否已存在
    if os.path.exists(output_file):
        print(f"已存在，跳过")
        skip_count += 1
        continue
    
    # 构建命令 - 使用 cmd /c 确保能找到 mmx
    cmd = [
        "cmd", "/c", "mmx", "music", "cover",
        "--model", MODEL,
        "--prompt", PROMPT,
        "--lyrics", LYRICS,
        "--audio-file", str(mp3_file),
        "--out", output_file
    ]
    
    print(f"正在翻唱...")
    
    try:
        # 执行命令
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
        
        if result.returncode == 0:
            print(f"[成功] {output_file}")
            success_count += 1
        else:
            print(f"[失败] {result.stderr}")
            fail_count += 1
            
    except subprocess.TimeoutExpired:
        print(f"[失败] 超时")
        fail_count += 1
    except Exception as e:
        print(f"[失败] {str(e)}")
        fail_count += 1
    
    # 等待避免频率限制
    if idx < len(mp3_files):
        print("等待 5 秒后处理下一首...")
        time.sleep(5)

# 总结
print(f"\n{'='*60}")
print("批量翻唱完成！")
print(f"{'='*60}")
print(f"总计: {len(mp3_files)} 首")
print(f"成功: {success_count} 首")
print(f"失败: {fail_count} 首")
print(f"跳过: {skip_count} 首")
print(f"输出目录: {OUTPUT_DIR}")
print(f"{'='*60}")
