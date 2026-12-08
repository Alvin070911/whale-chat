#!/usr/bin/env python3
"""鲸聊 · 语音转写（faster-whisper，CPU，不需要外部 ffmpeg —— PyAV 自带解码）。

用法：
    python transcribe.py <音频文件> [--model 模型目录] [--language zh] [--size small]

输出一行 JSON：
    {"ok": true, "text": "识别出的文字", "language": "zh", "seconds": 3.2, "elapsed": 1.8}
失败：
    {"ok": false, "error": "原因"}
"""
import argparse
import json
import sys
import time


def fail(message: str) -> int:
    print(json.dumps({"ok": False, "error": str(message)}, ensure_ascii=False))
    return 1


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("file")
    parser.add_argument("--model", default="")
    parser.add_argument("--size", default="small")
    parser.add_argument("--language", default="zh")
    parser.add_argument("--prompt", default="")
    args = parser.parse_args()

    try:
        from faster_whisper import WhisperModel
    except Exception as error:  # noqa: BLE001
        return fail("faster-whisper 没装好: %s" % error)

    source = args.model or args.size
    try:
        model = WhisperModel(source, device="cpu", compute_type="int8")
    except Exception as error:  # noqa: BLE001
        return fail("模型加载失败（%s）: %s" % (source, error))

    started = time.time()
    try:
        segments, info = model.transcribe(
            args.file,
            language=(args.language or "zh"),
            beam_size=5,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 350},
            condition_on_previous_text=False,
            initial_prompt=args.prompt or "以下是普通话对话。",
        )
        pieces = []
        for segment in segments:
            text = segment.text.strip()
            if text:
                pieces.append(text)
    except Exception as error:  # noqa: BLE001
        return fail("转写失败: %s" % error)

    print(
        json.dumps(
            {
                "ok": True,
                "text": "".join(pieces).strip(),
                "language": getattr(info, "language", args.language),
                "seconds": round(float(getattr(info, "duration", 0.0) or 0.0), 2),
                "elapsed": round(time.time() - started, 2),
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
