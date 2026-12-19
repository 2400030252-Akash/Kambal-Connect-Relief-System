"""Optional short, synthetic clips. Nothing is uploaded until audio is explicitly enabled."""

import base64
import binascii
import io
import json
import logging
import re
import wave
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException
from pydantic import Field, StrictBool

from app.config import settings
from app.models import Record
from app.services.aws import client
from app.services.core import correlation, require


class Clip(Record):
    wav: str = Field(min_length=1, max_length=2600000)
    language: Literal["en-IN", "hi-IN", "te-IN"]
    synthetic: StrictBool


def bucket():
    require(bool(settings.audio_bucket), "Transcribe is disabled. Use text intake.", 503)
    return settings.audio_bucket


def start(clip):
    name = bucket()
    require(clip.synthetic, "Only synthetic demonstration recordings are accepted.", 422)
    try:
        data = base64.b64decode(clip.wav, validate=True)
        with wave.open(io.BytesIO(data)) as audio:
            if (
                len(data) > 1921000
                or audio.getnchannels() != 1
                or audio.getsampwidth() != 2
                or audio.getframerate() != 16000
                or not 16000 <= audio.getnframes() <= 960000
                or len(audio.readframes(audio.getnframes())) != audio.getnframes() * 2
            ):
                raise ValueError
    except (wave.Error, EOFError, ValueError, binascii.Error):
        raise HTTPException(422, "Use a 1–60 second, 16 kHz mono PCM WAV clip.") from None
    job = "kambal-" + uuid4().hex
    key = "clips/" + job + ".wav"
    client("s3").put_object(
        Bucket=name, Key=key, Body=data, ContentType="audio/wav", ServerSideEncryption="AES256"
    )
    client("transcribe").start_transcription_job(
        TranscriptionJobName=job,
        LanguageCode=clip.language,
        Media={"MediaFileUri": f"s3://{name}/{key}"},
        MediaFormat="wav",
        MediaSampleRateHertz=16000,
        OutputBucketName=name,
        OutputKey=f"text/{job}.json",
        Tags=[
            {"Key": "Project", "Value": "KambalConnect"},
            {"Key": "Environment", "Value": "Hackathon"},
            {"Key": "ManagedBy", "Value": "InfrastructureAsCode"},
        ],
    )
    return {"job": job}


def check(job):
    name = bucket()
    require(re.fullmatch("kambal-[0-9a-f]{32}", job), "Unknown job", 404)
    task = client("transcribe").get_transcription_job(TranscriptionJobName=job)["TranscriptionJob"]
    require(
        task["Media"]["MediaFileUri"] == f"s3://{name}/clips/{job}.wav",
        "Job belongs to another application.",
        403,
    )
    status = task["TranscriptionJobStatus"]
    logging.getLogger(__name__).info("Transcription %s %s", correlation.get(), status)
    result = {"status": status}
    if status == "COMPLETED":
        obj = client("s3").get_object(Bucket=name, Key=f"text/{job}.json")
        text = json.loads(obj["Body"].read(2_000_000))["results"]["transcripts"][0]["transcript"]
        require(0 < len(text) <= 1000, "Transcript empty or too long. Use manual entry.", 422)
        result["text"] = text
    return result
