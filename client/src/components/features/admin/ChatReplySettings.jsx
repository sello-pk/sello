import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { useCreateQuickReplyMutation, useDeleteQuickReplyMutation, useGetChatbotConfigQuery, useGetQuickRepliesQuery, useUpdateChatbotConfigMutation, useUpdateQuickReplyMutation } from "../../../redux/services/adminApi";
import { EmptyState, LoadError, adminButton, adminCard, adminField, useConfirm } from "./AdminUI";

const blank = { title: "", message: "" };

const ChatReplySettings = () => {
  const { data: config, isError, error, refetch } = useGetChatbotConfigQuery();
  const { data: replies = [] } = useGetQuickRepliesQuery({});
  const [saveConfig, { isLoading: saving }] = useUpdateChatbotConfigMutation();
  const [create] = useCreateQuickReplyMutation();
  const [update] = useUpdateQuickReplyMutation();
  const [remove] = useDeleteQuickReplyMutation();
  const [auto, setAuto] = useState({ enabled: false, message: "" });
  const [draft, setDraft] = useState(blank);
  const [ask, dialog] = useConfirm();
  useEffect(() => { if (config) setAuto({ enabled: config.enabled, message: config.message }); }, [config]);
  const run = async (work, done) => { try { const answer = await work(); toast.success(answer?.message || done); return true; } catch (reason) { toast.error(reason?.data?.message || "Nothing was saved"); return false; } };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {dialog}
      <form className={adminCard} onSubmit={(event) => { event.preventDefault(); run(() => saveConfig(auto).unwrap(), "Saved"); }}>
        <h2 className="font-bold text-[#0B1736] dark:text-white">Automatic reply</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">Customers get this text once when nobody from the staff has written for 12 hours. It is your text, not an AI answer.</p>
        {isError ? <LoadError error={error} what="the automatic reply" onRetry={refetch} /> : <>
          <label className="mt-4 flex min-h-11 items-center gap-3 text-sm font-semibold"><input type="checkbox" className="size-5" checked={auto.enabled} onChange={(event) => setAuto({ ...auto, enabled: event.target.checked })} />Send an automatic reply</label>
          <label className="mt-2 block text-sm font-semibold">Text<textarea rows={4} maxLength={500} required={auto.enabled} minLength={10} className={`mt-1 ${adminField}`} value={auto.message} onChange={(event) => setAuto({ ...auto, message: event.target.value })} /></label>
          <button disabled={saving} className={`mt-4 ${adminButton.primary}`}>Save</button></>}
      </form>
      <div className={adminCard}>
        <h2 className="font-bold text-[#0B1736] dark:text-white">Quick replies</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">Ready texts that staff can pick while writing in a chat.</p>
        <form className="mt-4 space-y-3 text-sm font-semibold" onSubmit={async (event) => { event.preventDefault(); if (await run(() => draft.replyId ? update(draft).unwrap() : create(draft).unwrap(), "Saved")) setDraft(blank); }}>
          <label className="block">Name<input required maxLength={80} className={`mt-1 ${adminField}`} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
          <label className="block">Text<textarea required rows={3} maxLength={1000} className={`mt-1 ${adminField}`} value={draft.message} onChange={(event) => setDraft({ ...draft, message: event.target.value })} /></label>
          <div className="flex flex-wrap gap-2"><button className={adminButton.primary}>{draft.replyId ? "Save changes" : "Add quick reply"}</button>{draft.replyId && <button type="button" className={adminButton.secondary} onClick={() => setDraft(blank)}>Cancel</button>}</div>
        </form>
        <div className="mt-5">{!replies.length ? <EmptyState>No quick replies yet.</EmptyState> : <ul className="divide-y divide-gray-200 dark:divide-gray-700">{replies.map((row) => <li key={row._id} className="py-3 text-sm">
          <p className="font-semibold">{row.title}</p><p className="whitespace-pre-wrap break-words text-gray-600 dark:text-gray-300">{row.message}</p>
          <div className="mt-2 flex gap-2"><button type="button" className={adminButton.secondary} onClick={() => setDraft({ replyId: row._id, title: row.title, message: row.message })}>Edit</button>
            <button type="button" className={adminButton.secondary} onClick={async () => { if (await ask({ title: `Delete “${row.title}”?`, confirmText: "Delete", danger: true })) run(() => remove(row._id).unwrap(), "Deleted"); }}>Delete</button></div>
        </li>)}</ul>}</div>
      </div>
    </div>
  );
};

export default ChatReplySettings;
