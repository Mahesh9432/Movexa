import { useState } from "react";
import { sendConnectionRequest } from "../../api/connections";

export default function InvitePatient() {
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event) {
    event.preventDefault();
    setSending(true);
    setMessage("");
    try {
      const result = await sendConnectionRequest(email.trim());
      setMessage(result.message);
      setEmail("");
    } catch (err) {
      setMessage(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} className="bg-white border border-[#D9E3ED] rounded-xl p-5 space-y-3 text-sm">
      <label htmlFor="invite-email" className="block font-semibold text-[#193B62]">
        Invite a patient by email
      </label>
      <div className="flex flex-col sm:flex-row gap-3">
        <input id="invite-email" type="email" required value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="flex-1 min-w-0 rounded-lg border border-[#D9E3ED] p-2.5" />
        <button disabled={sending} className="rounded-lg bg-[#087F73] px-5 py-2.5 font-semibold text-white disabled:opacity-50">
          {sending ? "Sending..." : "Send request"}
        </button>
      </div>
      {message && <p role="status" className="text-gray-600">{message}</p>}
    </form>
  );
}
