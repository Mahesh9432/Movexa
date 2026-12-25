import { useEffect, useState } from "react";
import { answerConnectionRequest, getConnectionRequests } from "../../api/connections";

export default function ConnectionRequests({ onConnected }) {
  const [requests, setRequests] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getConnectionRequests().then(setRequests).catch((err) => setError(err.message));
  }, []);

  async function answer(id, action) {
    setBusy(true);
    setError("");
    try {
      await answerConnectionRequest(id, action);
      setRequests((list) => list.filter((item) => item.id !== id));
      if (action === "ACCEPT") await onConnected();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-sm">
      {requests.length === 0 && (
        <p className="text-gray-500">
          No requests yet. Give your physiotherapist the email you signed up with.
        </p>
      )}
      {requests.map((item) => (
        <div key={item.id} className="rounded-lg border border-[#D9E3ED] p-4 space-y-3">
          <p>
            <strong>{item.full_name}</strong>
            {[item.qualification, item.clinic_name].filter(Boolean).map((text) => `, ${text}`)}
            {" "}wants to connect. Accepting shares your contact details, injury information and progress.
          </p>
          <div className="flex gap-3">
            <button type="button" disabled={busy} onClick={() => answer(item.id, "ACCEPT")}
              className="rounded-lg bg-[#087F73] px-4 py-2 font-semibold text-white disabled:opacity-50">
              Accept
            </button>
            <button type="button" disabled={busy} onClick={() => answer(item.id, "DECLINE")}
              className="rounded-lg border border-[#D9E3ED] px-4 py-2 font-semibold disabled:opacity-50">
              Decline
            </button>
          </div>
        </div>
      ))}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  );
}
