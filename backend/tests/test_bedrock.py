import json
from unittest.mock import Mock

import pytest
from pydantic import ValidationError

from app.services.bedrock import BedrockExtractor


def make_extractor(data):
    client = Mock()

    client.converse.return_value = {
        "output": {
            "message": {
                "content": [{"text": json.dumps(data)}]
            }
        }
    }

    return BedrockExtractor(client, "test-model"), client


def valid_request():
    return {
        "people": 80,
        "existing": 30,
        "urgency": "High",
        "language": "English",
        "items": [
            {"category": "Blankets", "quantity": 50}
        ]
    }


def test_valid_extraction():
    extractor, client = make_extractor(valid_request())

    result = extractor.extract(
        "80 people and 30 blankets. Need 50 more.",
        "English"
    )

    assert result.people == 80
    assert result.existing == 30
    assert result.items[0].quantity == 50
    client.converse.assert_called_once()


def test_inconsistent_quantity():
    data = valid_request()
    data["items"][0]["quantity"] = 90

    extractor, _ = make_extractor(data)

    with pytest.raises(ValidationError):
        extractor.extract("Test request", "English")


def test_missing_information():
    extractor, _ = make_extractor({})

    with pytest.raises(ValidationError):
        extractor.extract("We need blankets", "English")


def test_duplicate_categories():
    data = valid_request()
    data["items"].append({
        "category": "Blankets",
        "quantity": 10
    })

    extractor, _ = make_extractor(data)

    with pytest.raises(ValidationError):
        extractor.extract("Test request", "English")
