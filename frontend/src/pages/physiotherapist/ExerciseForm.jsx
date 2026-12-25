import { useState } from "react";
import { RefreshCw, X } from "lucide-react";

import ExerciseVideo from "../../components/common/ExerciseVideo";
import { createExercise, updateExercise } from "../../api/exercises";

const inputClass =
  "w-full bg-[#F4F7FB] border border-[#D9E3ED] p-3 rounded-xl text-sm font-medium text-[#193B62] outline-none focus:border-[#087F73]";

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export default function ExerciseForm({
  exercise = null,
  onSaved,
  onCancel,
}) {
  const isEditing = Boolean(exercise?.id);

  const [name, setName] = useState(exercise?.name ?? "");
  const [targetJoint, setTargetJoint] = useState(exercise?.target_joint ?? "");
  const [instructions, setInstructions] = useState(exercise?.instructions ?? "");
  const [videoUrl, setVideoUrl] = useState(exercise?.video_url ?? "");
  const [minAngle, setMinAngle] = useState(
    exercise?.min_angle_threshold ?? ""
  );
  const [maxAngle, setMaxAngle] = useState(
    exercise?.max_angle_threshold ?? ""
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    const trimmedName = name.trim();
    const trimmedJoint = targetJoint.trim();
    const trimmedInstructions = instructions.trim();
    const trimmedVideoUrl = videoUrl.trim();

    if (!trimmedName || !trimmedJoint) {
      setError("Exercise name and target joint are required.");
      return;
    }

    if (trimmedVideoUrl) {
      if (trimmedVideoUrl.length > 500) {
        setError("Video URL must be 500 characters or fewer.");
        return;
      }

      if (/\s/.test(trimmedVideoUrl) || !isValidHttpUrl(trimmedVideoUrl)) {
        setError("Video URL must start with http:// or https://.");
        return;
      }
    }

    const parsedMin = minAngle === "" ? null : Number(minAngle);
    const parsedMax = maxAngle === "" ? null : Number(maxAngle);

    if (parsedMin !== null && (Number.isNaN(parsedMin) || parsedMin < 0)) {
      setError("Minimum angle must be 0 or greater.");
      return;
    }

    if (parsedMax !== null && (Number.isNaN(parsedMax) || parsedMax < 0)) {
      setError("Maximum angle must be 0 or greater.");
      return;
    }

    if (
      parsedMin !== null &&
      parsedMax !== null &&
      parsedMin > parsedMax
    ) {
      setError("Minimum angle cannot exceed maximum angle.");
      return;
    }

    const payload = {
      name: trimmedName,
      target_joint: trimmedJoint,
      instructions: trimmedInstructions || null,
      video_url: trimmedVideoUrl || null,
      min_angle_threshold: parsedMin,
      max_angle_threshold: parsedMax,
    };

    setSaving(true);

    try {
      const saved = isEditing
        ? await updateExercise(exercise.id, payload)
        : await createExercise({ ...payload, is_active: true });

      onSaved?.(saved, isEditing);
    } catch (err) {
      setError(
        err?.message ||
          `Unable to ${isEditing ? "update" : "create"} exercise.`
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white border border-[#D9E3ED] rounded-2xl p-5 md:p-7 shadow-sm space-y-5">
      <div className="flex justify-between items-center border-b border-[#D9E3ED] pb-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#087F73]">
            Exercise Library
          </p>
          <h2 className="text-lg font-bold text-[#193B62] mt-1">
            {isEditing ? "Edit Exercise Details" : "Add New Exercise"}
          </h2>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-semibold text-gray-500 hover:text-gray-800 flex items-center gap-1"
        >
          <X size={15} />
          Close
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg text-xs">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-[#193B62]">
              Exercise Name
            </label>
            <input
              type="text"
              required
              maxLength={150}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g., Knee Extension"
              className={inputClass}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-[#193B62]">
              Target Joint
            </label>
            <input
              type="text"
              required
              maxLength={100}
              value={targetJoint}
              onChange={(event) => setTargetJoint(event.target.value)}
              placeholder="e.g., Knee"
              className={inputClass}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-[#193B62]">
            Description / Instructions
          </label>
          <textarea
            rows={4}
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
            placeholder="Describe starting position, movement steps, breathing, and safety precautions..."
            className={`${inputClass} resize-y`}
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-[#193B62]">
            Demo Video URL (optional)
          </label>
          <input
            type="url"
            maxLength={500}
            value={videoUrl}
            onChange={(event) => setVideoUrl(event.target.value)}
            placeholder="https://www.youtube.com/watch?v=... or direct .mp4 URL"
            className={inputClass}
          />
          <p className="text-[11px] text-gray-500">
            Supports YouTube, Vimeo, direct video links (.mp4, .webm), or any
            valid http/https link.
          </p>
        </div>

        {videoUrl.trim() && isValidHttpUrl(videoUrl.trim()) && (
          <div className="rounded-xl border border-[#D9E3ED] bg-[#F4F7FB] p-4">
            <ExerciseVideo
              videoUrl={videoUrl.trim()}
              title={name.trim() || "Exercise video preview"}
              label="Video Preview"
              compact
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-[#193B62]">
              Min Angle Threshold (deg, optional)
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={minAngle}
              onChange={(event) => setMinAngle(event.target.value)}
              placeholder="e.g., 0"
              className={inputClass}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-[#193B62]">
              Max Angle Threshold (deg, optional)
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={maxAngle}
              onChange={(event) => setMaxAngle(event.target.value)}
              placeholder="e.g., 90"
              className={inputClass}
            />
          </div>
        </div>

        <div className="pt-3 flex justify-end gap-2 border-t border-[#D9E3ED]">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 border border-[#D9E3ED] rounded-xl text-xs font-semibold text-gray-600 hover:bg-gray-50"
          >
            Cancel
          </button>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 bg-[#087F73] text-white rounded-xl text-xs font-bold hover:bg-[#06655c] disabled:opacity-50 flex items-center gap-2"
          >
            {saving && <RefreshCw size={14} className="animate-spin" />}
            {saving
              ? "Saving..."
              : isEditing
                ? "Save Exercise Changes"
                : "Save Exercise"}
          </button>
        </div>
      </form>
    </section>
  );
}