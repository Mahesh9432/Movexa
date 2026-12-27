from voice_commands import VoiceCommandListener

# Test parsing, confidence thresholds, echo guard, and cooldowns silently
speaking = {"active": False}
listener = VoiceCommandListener(
    enabled=True,
    min_confidence=0.70,
    stop_confidence=0.75,
    cooldown_seconds=1.2,
    backend="none",
    echo_guard=lambda: speaking["active"],
)

# 1. READY line marks listener available
listener._parse_and_enqueue("READY|en-US")
assert listener.available is True
assert listener.status_message == "en-US"

# 2. Low-confidence "stop" is ignored
assert listener._parse_and_enqueue("CMD|0.55|stop", now=1.0) is None
assert listener.poll() is None

# 3. High-confidence "stop" is accepted
assert listener._parse_and_enqueue("CMD|0.91|stop", now=2.0) == "stop"
item = listener.poll()
assert item == ("stop", "stop", 0.91)

# 4. Cooldown blocks duplicate trigger immediately after
assert listener._parse_and_enqueue("CMD|0.92|quit", now=2.5) is None
assert listener.poll() is None

# 5. Echo guard suppresses commands while VoiceCoach is speaking
speaking["active"] = True
assert listener._parse_and_enqueue("CMD|0.95|reset", now=5.0) is None
speaking["active"] = False
assert listener._parse_and_enqueue("CMD|0.88|reset", now=5.2) == "reset"
assert listener.poll()[0] == "reset"

# 6. Other actions map cleanly
assert listener._parse_and_enqueue("CMD|0.82|pause recording", now=8.0) == "pause"
assert listener.poll()[0] == "pause"
assert listener._parse_and_enqueue("CMD|0.85|unmute", now=10.0) == "unmute"
assert listener.poll()[0] == "unmute"

# 7. Unknown phrase ignored
assert listener._parse_and_enqueue("CMD|0.99|hello world", now=12.0) is None
assert listener.poll() is None

listener.close()
print("All voice command tests passed!")
