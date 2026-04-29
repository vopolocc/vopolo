#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
MiniMax 批量翻唱脚本 - Python 版本
使用 mmx-cli 工具

用法:
  python batch_cover.py --source "D:\music" --output "D:\output" --prompt "钢琴伴奏" --lyrics-file lyrics.txt
  python batch_cover.py --help
"""

import argparse
import os
import subprocess
import sys
import time
from pathlib import Path


def parse_args():
    parser = argparse.ArgumentParser(
        description="MiniMax 批量翻唱工具 - 使用 mmx-cli 批量处理 mp3 文件",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=r"""
示例:
  python batch_cover.py -s D:\music -o D:\output
  python batch_cover.py -s D:\music -o D:\output -p "钢琴伴奏，清晰旋律"
  python batch_cover.py -s D:\music -o D:\output --lyrics-file lyrics.txt
        """
    )
    parser.add_argument("-s", "--source", required=True, help="源 mp3 文件目录")
    parser.add_argument("-o", "--output", required=True, help="翻唱输出目录")
    parser.add_argument("-p", "--prompt", default="钢琴伴奏，清晰旋律，温柔抒情", help="风格提示词")
    parser.add_argument("-m", "--model", default="music-cover", help="模型名称 (默认: music-cover)")
    parser.add_argument("-l", "--lyrics", default="", help="歌词内容（直接传入）")
    parser.add_argument("--lyrics-file", default="", help="从文件读取歌词")
    parser.add_argument("--delay", type=int, default=5, help="每首歌曲之间等待秒数 (默认: 5)")
    parser.add_argument("--timeout", type=int, default=600, help="单首歌曲超时秒数 (默认: 600)")
    return parser.parse_args()


def get_lyrics(args):
    """获取歌词内容"""
    if args.lyrics_file:
        try:
            with open(args.lyrics_file, "r", encoding="utf-8") as f:
                return f.read().strip()
        except FileNotFoundError:
            print(f"[错误] 歌词文件不存在: {args.lyrics_file}")
            sys.exit(1)
    if args.lyrics:
        return args.lyrics
    # 默认歌词（英文歌词效果更好）
    return "la la la la la la la la la la la la la la la la la la la la la la la la la la la la la la"


def check_mmx():
    """检查 mmx CLI 是否可用"""
    try:
        result = subprocess.run(
            ["cmd", "/c", "mmx", "--version"],
            capture_output=True, text=True, timeout=10
        )
        if result.returncode != 0:
            print("[错误] mmx CLI 未正确安装或配置")
            print("请访问 https://www.minimaxi.com 获取安装说明")
            sys.exit(1)
    except FileNotFoundError:
        print("[错误] 未找到 mmx 命令")
        print("请确保已安装 mmx CLI 并添加到系统 PATH")
        sys.exit(1)
    except subprocess.TimeoutExpired:
        print("[警告] mmx 响应超时，但将继续尝试翻唱")


def main():
    args = parse_args()

    source_dir = args.source
    output_dir = args.output
    prompt = args.prompt
    model = args.model
    lyrics = get_lyrics(args)

    # 检查源目录
    if not os.path.isdir(source_dir):
        print(f"[错误] 源目录不存在: {source_dir}")
        sys.exit(1)

    # 创建输出目录
    os.makedirs(output_dir, exist_ok=True)

    # 检查 mmx CLI
    check_mmx()

    # 获取所有 mp3 文件
    mp3_files = list(Path(source_dir).glob("*.mp3"))

    if not mp3_files:
        print(f"[错误] 在 {source_dir} 中未找到 mp3 文件！")
        sys.exit(1)

    print("=" * 60)
    print("MiniMax 批量翻唱工具")
    print("=" * 60)
    print(f"源目录: {source_dir}")
    print(f"输出目录: {output_dir}")
    print(f"风格: {prompt}")
    print(f"模型: {model}")
    print(f"歌词: {lyrics[:50]}{'...' if len(lyrics) > 50 else ''} ({len(lyrics)} 字符)")
    print(f"找到 {len(mp3_files)} 首歌曲\n")

    success_count = 0
    fail_count = 0
    skip_count = 0

    for idx, mp3_file in enumerate(mp3_files, 1):
        song_name = mp3_file.stem
        output_file = os.path.join(output_dir, f"{song_name}_cover.mp3")

        print(f"\n{'='*60}")
        print(f"[{idx}/{len(mp3_files)}] 处理: {song_name}")
        print(f"{'='*60}")

        # 检查是否已存在
        if os.path.exists(output_file):
            print(f"已存在，跳过")
            skip_count += 1
            continue

        # 构建命令
        cmd = [
            "cmd", "/c", "mmx", "music", "cover",
            "--model", model,
            "--prompt", prompt,
            "--lyrics", lyrics,
            "--audio-file", str(mp3_file),
            "--out", output_file
        ]

        print("正在翻唱...")

        try:
            result = subprocess.run(cmd, capture_output=True, text=True, timeout=args.timeout)

            if result.returncode == 0:
                print(f"[成功] {output_file}")
                success_count += 1
            else:
                print(f"[失败] 返回码 {result.returncode}: {result.stderr[:300]}")
                fail_count += 1

        except subprocess.TimeoutExpired:
            print(f"[失败] 超时（{args.timeout}秒）")
            fail_count += 1
        except Exception as e:
            print(f"[失败] {str(e)}")
            fail_count += 1

        # 等待避免频率限制
        if idx < len(mp3_files):
            print(f"等待 {args.delay} 秒后处理下一首...")
            time.sleep(args.delay)

    # 总结
    print(f"\n{'='*60}")
    print("批量翻唱完成！")
    print(f"{'='*60}")
    print(f"总计: {len(mp3_files)} 首")
    print(f"成功: {success_count} 首")
    print(f"失败: {fail_count} 首")
    print(f"跳过: {skip_count} 首")
    print(f"输出目录: {output_dir}")
    print(f"{'='*60}")

    if fail_count > 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
