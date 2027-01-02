import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Github, ExternalLink, Mail } from "lucide-react";
import { uiText, useUiLanguage } from "../i18n";
import { sendContactMessage } from "../api/client";

export const ContactPage: React.FC = () => {
  useUiLanguage();
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactTopic, setContactTopic] = useState("feedback");
  const [contactMessage, setContactMessage] = useState("");
  const [contactLoading, setContactLoading] = useState(false);
  const [contactResult, setContactResult] = useState<"sent" | "failed" | null>(null);

  const handleContactSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (contactLoading || !contactMessage.trim()) return;
    setContactLoading(true);
    setContactResult(null);
    try {
      await sendContactMessage({
        name: contactName.trim(),
        email: contactEmail.trim(),
        topic: contactTopic,
        message: contactMessage.trim(),
      });
      setContactResult("sent");
      setContactMessage("");
    } catch {
      setContactResult("failed");
    } finally {
      setContactLoading(false);
    }
  };
  return (
    <main className="min-h-screen bg-white">
      <div className="max-w-7xl mx-auto px-6 pt-6">
        <Link to="/" className="text-[#1A7456] font-semibold hover:underline">← {uiText("Back to MLOpsLite")}</Link>
      </div>
      {/* ── Contact Us & Open-Source Community Section (Split Premium Layout) ── */}
      <section id="contact" className="py-24 bg-white relative overflow-hidden border-t border-slate-100">
        {/* Subtle background ambient gradients */}
        <div className="absolute top-12 left-10 w-96 h-96 bg-emerald-100/40 rounded-full blur-3xl pointer-events-none -z-10" />
        <div className="absolute bottom-10 right-10 w-96 h-96 bg-teal-50/80 rounded-full blur-3xl pointer-events-none -z-10" />

        <div className="max-w-7xl mx-auto px-6 relative z-10">
          {/* Section Heading */}
          <div className="text-center max-w-3xl mx-auto mb-16 space-y-3">
            <h2 className="font-display text-3xl sm:text-4xl font-black text-slate-900 tracking-tight">{uiText("Get in Touch with the")}<span className="text-transparent bg-clip-text bg-gradient-to-r from-[#3BB48C] to-[#1E6B52]">{uiText("MLOpsLite Community")}</span>
            </h2>
            <p className="text-slate-600 text-sm sm:text-base">{uiText("Have questions about self-hosting, encountered an issue with Docker model serving, or want to contribute to the open-source platform? We're here to help.")}</p>
          </div>

          {/* Premium Split Card (Inspired by reference design: Left Illustration + Right Dark Form) */}
          <div className="relative rounded-3xl bg-white border border-slate-200/90 shadow-2xl shadow-slate-200/60 overflow-hidden">
            {/* Corner organic decorative circular accents matching brand colors */}
            <div className="absolute -top-12 -left-12 w-32 h-32 rounded-full bg-[#3BB48C]/15 pointer-events-none z-0" />
            <div className="absolute -bottom-16 -left-16 w-40 h-40 rounded-full bg-teal-100/50 pointer-events-none z-0" />

            <div className="grid grid-cols-1 lg:grid-cols-12 relative z-10">
              {/* ── Left Side: Light & Friendly with MLOps Character Illustration ── */}
              <div className="lg:col-span-6 p-8 sm:p-12 lg:p-14 bg-gradient-to-br from-white via-[#F8FCFA] to-[#EFFBF6] flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-100">
                <div className="space-y-3">
                  <h3 className="font-display text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">{uiText("Contact Us")}</h3>
                  <p className="text-slate-600 text-sm leading-relaxed">{uiText("MLOpsLite is built for data scientists and engineers who demand sovereignty over their MLOps stack. Share your feedback, report a bug, or ask for architecture advice.")}</p>
                </div>

                {/* Character Illustration with MLOps Tablet, Exclamation & Question Marks, and Star Rating */}
                <div className="my-8 relative group flex items-center justify-center">
                  <div className="relative max-w-md w-full rounded-2xl overflow-hidden border border-emerald-100/60 shadow-md bg-white p-2">
                    <img
                      src="/contact-illustration.jpg"
                      alt={uiText("MLOpsLite Open Source Support and Community")}
                      className="w-full h-auto object-contain rounded-xl select-none transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                  </div>
                </div>

                {/* Open Source Channels & Badges */}
                <div className="pt-4 border-t border-slate-200/60 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <Github className="w-4 h-4 text-slate-700" />
                    <span className="font-semibold text-slate-700">{uiText("Youssef-Laaroussi/MLOpsLite")}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <a
                      href="https://github.com/Youssef-Laaroussi/MLOpsLite/issues"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#3BB48C] hover:text-[#2E8B6D] font-bold inline-flex items-center gap-1 hover:underline"
                    >{uiText("GitHub Issues")}<ExternalLink className="w-3 h-3" />
                    </a>
                    <span className="text-slate-300">•</span>
                    <a
                      href="https://github.com/Youssef-Laaroussi/MLOpsLite"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#3BB48C] hover:text-[#2E8B6D] font-bold inline-flex items-center gap-1 hover:underline"
                    >{uiText("Star Repo")}<ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </div>

              {/* ── Right Side: Dark Rich Panel with High-Contrast Form ── */}
              <div className="lg:col-span-6 bg-[#0F172A] p-8 sm:p-12 lg:p-14 text-white flex flex-col justify-center relative overflow-hidden">
                {/* Decorative dark elements matching the style */}
                <div className="absolute top-0 right-0 w-36 h-36 rounded-full bg-[#3BB48C]/10 blur-2xl pointer-events-none" />
                <div className="absolute -bottom-10 -right-10 w-40 h-40 rounded-full bg-emerald-500/10 pointer-events-none" />
                <div className="absolute top-8 right-8 w-20 h-20 rounded-full bg-slate-800/60 pointer-events-none" />

                <div className="relative z-10 max-w-lg mx-auto w-full">
                  <div className="mb-8">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-slate-800 border border-slate-700 text-[#3BB48C] text-xs font-mono font-medium mb-3">
                      <Mail className="w-3.5 h-3.5" />{uiText("Direct Maintainer Inbox")}</div>
                    <h4 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">{uiText("Send a Message")}</h4>
                    <p className="text-slate-400 text-xs sm:text-sm mt-1">{uiText("Fill out the form below. For code patches, PRs or issue tracking, feel free to link your GitHub username.")}</p>
                  </div>

                    <form onSubmit={handleContactSubmit} className="space-y-5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">{uiText("Name")}</label>
                        <input
                          type="text"
                          required
                          value={contactName}
                          maxLength={120}
                          onChange={(e) => setContactName(e.target.value)}
                          placeholder={uiText("Your Name (or GitHub Handle)")}
                          className="w-full px-4 py-3 rounded-xl bg-slate-800/90 border border-slate-700 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-[#3BB48C] focus:ring-2 focus:ring-[#3BB48C]/20 transition"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">{uiText("Email Address")}</label>
                        <input
                          type="email"
                          required
                          value={contactEmail}
                          maxLength={254}
                          onChange={(e) => setContactEmail(e.target.value)}
                          placeholder={uiText("name@organization.org")}
                          className="w-full px-4 py-3 rounded-xl bg-slate-800/90 border border-slate-700 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-[#3BB48C] focus:ring-2 focus:ring-[#3BB48C]/20 transition"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">{uiText("Topic / Category")}</label>
                        <select
                          value={contactTopic}
                          onChange={(e) => setContactTopic(e.target.value)}
                          className="w-full px-4 py-3 rounded-xl bg-slate-800/90 border border-slate-700 text-white text-sm focus:outline-none focus:border-[#3BB48C] focus:ring-2 focus:ring-[#3BB48C]/20 transition cursor-pointer"
                        >
                          <option value="feedback">{uiText("Open Source Feedback & Ideas")}</option>
                          <option value="selfhosted">{uiText("Self-Hosted Setup & Docker Serving")}</option>
                          <option value="bug">{uiText("Bug Report / Anomaly")}</option>
                          <option value="contribute">{uiText("Contributing Code / Feature PR")}</option>
                          <option value="enterprise">{uiText("Self-Hosted Enterprise Advisory")}</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1.5">{uiText("Message")}</label>
                        <textarea
                          required
                          rows={4}
                          value={contactMessage}
                          maxLength={5000}
                          onChange={(e) => setContactMessage(e.target.value)}
                          placeholder={uiText("Tell us what you are working on, any questions about MLOpsLite, or details about your deployment setup...")}
                          className="w-full px-4 py-3 rounded-xl bg-slate-800/90 border border-slate-700 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-[#3BB48C] focus:ring-2 focus:ring-[#3BB48C]/20 transition resize-none"
                        />
                      </div>

                      <div className="pt-2">
                        <button
                          type="submit"
                          disabled={contactLoading}
                          className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-[#3BB48C] hover:bg-[#329F7B] active:bg-[#288365] text-white font-bold text-sm transition shadow-lg shadow-[#3BB48C]/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          {contactLoading ? uiText("Sending…") : uiText("Send Message")}
                        </button>
                      </div>
                      {contactResult === "sent" && <p role="status" className="text-sm text-emerald-300">{uiText("Your message was sent.")}</p>}
                      {contactResult === "failed" && <p role="alert" className="text-sm text-rose-300">{uiText("Could not send your message. Please try again or use GitHub Issues.")}</p>}
                    </form>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

    </main>
  );
};
