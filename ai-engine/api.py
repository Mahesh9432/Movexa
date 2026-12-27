
from pydantic import BaseModel, Field
from fastapi import WebSocket, WebSocketDisconnect, FastAPI
from typing import Optional

app = FastAPI(
    title="Movexa AI Movement Analysis API",
    description="API for AI-powered squat analysis",
    version="1.0.0"
)


# Session summary model
class SessionSummary(BaseModel):
    total_reps: int
    duration_seconds: float
    reps_per_minute: float

class IndividualRep(BaseModel):
    rep_number: int
    min_knee_angle: float
    max_knee_angle: float
    rom_degrees: float
    min_hip_angle: Optional[float] = None
    max_hip_angle: Optional[float] = None
    hip_rom_degrees: Optional[float] = None
    max_back_angle: Optional[float] = None
    squat_depth_category: Optional[str] = None
    duration_seconds: float
    assessment_status: str
    sample_count: int
    compensation_issues: list[str] = Field(default_factory=list)

# AI result model
class AIResult(BaseModel):
    session_id: str
    exercise: str
    repetitions: int
    current_phase: str
    knee_angle: Optional[float] = None
    hip_angle: Optional[float] = None
    back_angle: Optional[float] = None
    left_knee_angle: Optional[float] = None
    right_knee_angle: Optional[float] = None
    left_hip_angle: Optional[float] = None
    right_hip_angle: Optional[float] = None
    feedback: str
    session_summary: SessionSummary
    individual_repetitions: list[IndividualRep] = Field(default_factory=list)
    compensation_issues: list[str] = Field(default_factory=list)
    recording_dir: Optional[str] = None
    video_path: Optional[str] = None
    report_path: Optional[str] = None
    doctor_analytics: Optional[dict] = None
    



@app.get("/")
def home():
    return {
        "message": "Welcome to Movexa AI API",
        "status": "Running successfully"
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "Movexa AI Engine"
    }


@app.get("/api/ai/status")
def ai_status():
    return {
        "ai_engine": "Active",
        "exercise_supported": [
            "Squat",
            "Shoulder Abduction",
            "Shoulder Flexion",
            "Overhead Press",
            "Elbow Flexion",
            "Knee Extension",
            "Hip Abduction",
        ],
        "pose_detection": "MediaPipe",
        "status": "Ready"
    }


# Receive AI analysis results
@app.post("/api/ai/results")
def receive_ai_result(result: AIResult):
    return {
        "message": "AI result received successfully",
        "data": result
    }


# WebSocket for real-time AI updates
@app.websocket("/ws/ai/live")
async def live_ai_updates(websocket: WebSocket):

    await websocket.accept()

    try:
        while True:
            data = await websocket.receive_json()

            await websocket.send_json({
                "message": "Live AI data received",
                "data": data
            })

    except WebSocketDisconnect:
        print("Frontend disconnected from AI WebSocket")
