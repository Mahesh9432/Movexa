from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import (
    get_current_user,
    require_verified_physiotherapist,
)
from app.database.connection import get_db
from app.main import app


@pytest.fixture
def db():
    return MagicMock()


@pytest.fixture
def client(db):
    def override_get_db():
        yield db

    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()


@pytest.fixture
def physiotherapist_user():
    return SimpleNamespace(
        id=uuid4(),
        role="PHYSIOTHERAPIST",
        is_active=True,
    )


def authenticate_as_verified_physio(user):
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[
        require_verified_physiotherapist
    ] = lambda: user


def test_create_exercise_with_description_and_video_url(
    client,
    db,
    physiotherapist_user,
):
    authenticate_as_verified_physio(physiotherapist_user)
    now = datetime.now(timezone.utc)

    def refresh_exercise(exercise):
        exercise.id = uuid4()
        exercise.created_at = now

    db.refresh.side_effect = refresh_exercise

    response = client.post(
        "/api/exercises",
        json={
            "name": "Knee Extension",
            "target_joint": "Knee",
            "min_angle_threshold": 0,
            "max_angle_threshold": 90,
            "instructions": "  Slowly extend the knee and hold for 2 seconds.  ",
            "video_url": "  https://www.youtube.com/watch?v=dQw4w9WgXcQ  ",
            "is_active": True,
        },
    )

    assert response.status_code == 201
    body = response.json()
    assert body["name"] == "Knee Extension"
    assert (
        body["instructions"]
        == "Slowly extend the knee and hold for 2 seconds."
    )
    assert body["video_url"] == "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
    db.add.assert_called_once()
    db.commit.assert_called_once()


def test_create_exercise_normalizes_blank_optional_fields(
    client,
    db,
    physiotherapist_user,
):
    authenticate_as_verified_physio(physiotherapist_user)
    now = datetime.now(timezone.utc)

    def refresh_exercise(exercise):
        exercise.id = uuid4()
        exercise.created_at = now

    db.refresh.side_effect = refresh_exercise

    response = client.post(
        "/api/exercises",
        json={
            "name": "Shoulder Flexion",
            "target_joint": "Shoulder",
            "instructions": "   ",
            "video_url": "",
        },
    )

    assert response.status_code == 201
    body = response.json()
    assert body["instructions"] is None
    assert body["video_url"] is None


@pytest.mark.parametrize(
    "bad_url",
    [
        "javascript:alert(1)",
        "data:text/html,<script>alert(1)</script>",
        "ftp://example.com/demo.mp4",
        "not-a-url",
        "https://example.com/video with spaces.mp4",
        "https://example.com/" + "a" * 490,
    ],
)
def test_create_exercise_rejects_invalid_video_url(
    client,
    physiotherapist_user,
    bad_url,
):
    authenticate_as_verified_physio(physiotherapist_user)

    response = client.post(
        "/api/exercises",
        json={
            "name": "Heel Slides",
            "target_joint": "Knee",
            "video_url": bad_url,
        },
    )

    assert response.status_code == 422


def test_update_exercise_updates_and_clears_video_url(
    client,
    db,
    physiotherapist_user,
):
    authenticate_as_verified_physio(physiotherapist_user)
    exercise_id = uuid4()
    exercise = SimpleNamespace(
        id=exercise_id,
        name="Knee Extension",
        target_joint="Knee",
        min_angle_threshold=0,
        max_angle_threshold=90,
        instructions="Old instructions",
        video_url="https://example.com/old.mp4",
        is_active=True,
        created_at=datetime.now(timezone.utc),
    )

    query = MagicMock()
    query.filter.return_value.first.return_value = exercise
    db.query.return_value = query

    response = client.patch(
        f"/api/exercises/{exercise_id}",
        json={
            "instructions": "Updated description",
            "video_url": "https://vimeo.com/123456789",
        },
    )

    assert response.status_code == 200
    assert response.json()["instructions"] == "Updated description"
    assert response.json()["video_url"] == "https://vimeo.com/123456789"

    clear_response = client.patch(
        f"/api/exercises/{exercise_id}",
        json={"video_url": "   "},
    )

    assert clear_response.status_code == 200
    assert clear_response.json()["video_url"] is None


def test_list_exercises_returns_video_url_and_instructions(
    client,
    db,
):
    patient_user = SimpleNamespace(
        id=uuid4(),
        role="PATIENT",
        is_active=True,
    )
    app.dependency_overrides[get_current_user] = lambda: patient_user

    exercise = SimpleNamespace(
        id=uuid4(),
        name="Ankle Pumps",
        target_joint="Ankle",
        min_angle_threshold=None,
        max_angle_threshold=None,
        instructions="Point and flex your ankle gently.",
        video_url="https://youtu.be/dQw4w9WgXcQ",
        is_active=True,
        created_at=datetime.now(timezone.utc),
    )

    query = MagicMock()
    query.filter.return_value.order_by.return_value.all.return_value = [
        exercise
    ]
    db.query.return_value = query

    response = client.get("/api/exercises")

    assert response.status_code == 200
    assert response.json()[0]["instructions"] == (
        "Point and flex your ankle gently."
    )
    assert response.json()[0]["video_url"] == "https://youtu.be/dQw4w9WgXcQ"