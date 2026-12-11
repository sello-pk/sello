import { useEffect, useId, useState } from "react";
import { motion as Motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, ChevronDown, ChevronUp, Clock, ShieldCheck, User } from "lucide-react";
import { FaCheck } from "react-icons/fa6";

/** Format markdown-like blog content to safe HTML */
function formatBlogContent(text) {
  if (!text || typeof text !== "string") return "";
  const blocks = text.split(/\n\n+/);
  const out = [];
  const bold = (s) =>
    s.replace(
      /\*\*(.*?)\*\*/g,
      '<strong class="font-semibold text-gray-900">$1</strong>',
    );

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;

    const lines = trimmed.split("\n");
    const firstLine = lines[0] || "";

    // Table: multiple lines with pipes
    if (
      lines.length >= 2 &&
      firstLine.includes("|") &&
      lines.every((l) => l.includes("|"))
    ) {
      const rows = lines
        .map((l) =>
          l
            .split("|")
            .map((c) => c.trim())
            .filter(Boolean),
        )
        .filter((cells) => cells.length > 0);
      const isSeparator = (cells) => cells.every((c) => /^[-:]+$/.test(c));
      const headerRow = rows[0] || [];
      const dataRows = rows.filter((_, i) => i > 0 && !isSeparator(rows[i]));
      out.push(
        '<div class="overflow-x-auto my-6 rounded-xl border border-gray-200"><table class="w-full text-left text-sm"><thead><tr class="bg-gray-50 border-b border-gray-200">',
      );
      headerRow.forEach((c) => {
        out.push(
          `<th class="px-4 py-3 font-semibold text-gray-900">${bold(c)}</th>`,
        );
      });
      out.push("</tr></thead><tbody>");
      dataRows.forEach((row, i) => {
        out.push(
          `<tr class="border-b border-gray-100 ${i % 2 === 0 ? "bg-white" : "bg-gray-50/50"}">`,
        );
        row.forEach((c) => {
          out.push(`<td class="px-4 py-3 text-gray-700">${bold(c)}</td>`);
        });
        out.push("</tr>");
      });
      out.push("</tbody></table></div>");
      continue;
    }

    // ## Heading
    if (firstLine.startsWith("## ") && lines.length === 1) {
      out.push(
        `<h2 class="text-2xl font-bold text-gray-900 mt-10 mb-4 first:mt-0">${bold(firstLine.slice(3))}</h2>`,
      );
      continue;
    }
    // ### Heading
    if (firstLine.startsWith("### ") && lines.length === 1) {
      out.push(
        `<h3 class="text-xl font-bold text-gray-900 mt-8 mb-3">${bold(firstLine.slice(4))}</h3>`,
      );
      continue;
    }

    // Unordered list (lines starting with - )
    if (
      lines.every((l) => l.trimStart().startsWith("- ") || l.trimStart() === "")
    ) {
      out.push('<ul class="list-none space-y-2 my-4">');
      lines.forEach((l) => {
        const content = l.replace(/^\s*-\s*/, "").trim();
        if (content)
          out.push(
            `<li class="flex items-start gap-3"><span class="w-2 h-2 rounded-full bg-primary-500 flex-shrink-0 mt-2.5"></span><span class="text-gray-700">${bold(content)}</span></li>`,
          );
      });
      out.push("</ul>");
      continue;
    }

    // Paragraph(s)
    const para = trimmed.split(/\n/).join(" ");
    out.push(`<p class="mb-5 text-gray-700 leading-relaxed">${bold(para)}</p>`);
  }

  return out.join("");
}

export default function GuideCards({
  posts,
  checklistTitle = "Key points",
  checklistFirst = false,
  initialPostId = null,
  scrollToInitialPost = true,
  formatContent = formatBlogContent,
}) {
  const [expandedId, setExpandedId] = useState(initialPostId);
  const idPrefix = useId();
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (initialPostId === null || !scrollToInitialPost) return undefined;
    const frame = requestAnimationFrame(() => {
      document
        .getElementById(`${idPrefix}-card-${initialPostId}`)
        ?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [idPrefix, initialPostId, scrollToInitialPost]);

  const toggleStep = (id, returnFocus = false) => {
    setExpandedId((previous) => (previous === id ? null : id));
    const trigger = document.getElementById(`${idPrefix}-trigger-${id}`);
    if (returnFocus) trigger?.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      trigger?.scrollIntoView({
        block: returnFocus ? "center" : "nearest",
        behavior: "auto",
      });
    });
  };
  return (
    <div className="space-y-8 lg:space-y-12">
      {posts.map((post, index) => {
        const isImageLeft = index % 2 === 1; // odd = image left, even = image right
        const isExpanded = expandedId === post.id;
        const actionClass = "inline-flex min-h-11 items-center gap-2 rounded-xl px-6 py-3 font-semibold focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2";
        const primaryActionClass = "bg-primary-500 text-white shadow-md hover:shadow-lg hover:opacity-95";

        return (
          <article
            key={post.id}
            id={`${idPrefix}-card-${post.id}`}
            className="group scroll-mt-24 overflow-hidden rounded-3xl border border-stone-200/60 bg-[#FDFBF7] shadow-lg transition-shadow duration-300 hover:shadow-xl"
          >
            <div
              className={`flex flex-col ${isImageLeft ? "lg:flex-row-reverse" : "lg:flex-row"}`}
            >
              {/* Content area */}
              <div className="relative flex-1 flex flex-col justify-between p-6 sm:p-8 lg:p-10 min-h-[260px] lg:min-h-0 lg:min-w-0">
                <div>
                  {(post.author || post.date) && (
                    <div className="mb-4 flex items-center justify-between gap-2">
                      {post.author && (
                        <div className="flex items-center gap-2 text-gray-600">
                          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-200/80">
                            <User className="h-4 w-4 text-gray-600" />
                          </div>
                          <span className="text-sm font-medium text-gray-700">
                            {post.author}
                          </span>
                        </div>
                      )}
                      {post.date && <span className="text-sm text-gray-500">{post.date}</span>}
                    </div>
                  )}

                  <h3 className="mb-4 break-words text-2xl font-bold leading-tight text-primary-500 lg:text-3xl">
                    {post.title}
                  </h3>

                  {checklistFirst && post.items?.length ? (
                    <div className="mb-6">
                      <h4 className="mb-3 flex items-center gap-2 text-base font-bold text-gray-900 sm:text-lg">
                        <ShieldCheck className="h-5 w-5 text-primary-500" />
                        <span>{checklistTitle}</span>
                      </h4>
                      <ul>
                        {post.items.map((item) => (
                          <li
                            key={item}
                            className="my-2 flex items-center gap-2 text-gray-800"
                          >
                            <FaCheck className="h-5 w-5 shrink-0 rounded-full bg-white p-1 text-green-400 shadow-md md:h-7 md:w-7" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <p className="mb-6 text-base leading-relaxed text-gray-600 lg:text-lg">
                      {post.excerpt}
                    </p>
                  )}

                  {post.readMoreHref ? (
                    <a href={post.readMoreHref} className={`${actionClass} ${primaryActionClass}`}>
                      Read More
                      <ArrowUpRight className="h-5 w-5" aria-hidden />
                    </a>
                  ) : (
                    <button
                      type="button"
                      id={`${idPrefix}-trigger-${post.id}`}
                      onClick={() => toggleStep(post.id)}
                      aria-expanded={isExpanded}
                      aria-controls={`${idPrefix}-content-${post.id}`}
                      className={`${actionClass} cursor-pointer scroll-mt-24 scroll-mb-8 ${
                        isExpanded
                          ? "bg-primary-50 text-primary-800"
                          : primaryActionClass
                      }`}
                    >
                      <span>{isExpanded ? "Read Less" : "Read More"}</span>
                      {isExpanded ? (
                        <ChevronUp
                          className="w-5 h-5 transition-transform"
                          aria-hidden
                        />
                      ) : (
                        <ChevronDown
                          className="w-5 h-5 transition-transform"
                          aria-hidden
                        />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Image area */}
              <div className="relative aspect-[2/1] w-full overflow-hidden bg-slate-900/5 lg:aspect-auto lg:h-auto lg:min-h-[360px] lg:w-[520px] lg:flex-shrink-0 lg:self-stretch xl:w-[600px]">
                {/* Blurred fill: keeps the column full-height so the card never shows an empty strip below the image */}
                <img
                  src={post.image}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 h-full w-full scale-110 object-cover object-center blur-2xl"
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-slate-950/25" aria-hidden="true" />
                <img
                  src={post.image}
                  alt={post.imageAlt || post.title}
                  className="relative block h-full w-full object-contain object-center opacity-90"
                  loading="lazy"
                />
                {post.category && <div className="absolute top-5 left-5">
                  <span className="inline-flex items-center gap-2 bg-white/95 text-gray-800 px-3 py-1.5 rounded-full text-sm font-semibold shadow">
                    <span className="w-1.5 h-1.5 bg-primary-500 rounded-full" />
                    {post.category}
                  </span>
                </div>}
                {post.readTime && (
                  <div className="absolute bottom-5 left-5 flex items-center gap-2 text-white text-sm bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-lg shadow">
                    <Clock className="w-4 h-4 text-white" aria-hidden />
                    <span>{post.readTime}</span>
                  </div>
                )}
              </div>
            </div>
            <div id={`${idPrefix}-content-${post.id}`} hidden={!isExpanded}>
              {isExpanded && (
                <Motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{
                    duration: reduceMotion ? 0 : 0.18,
                    ease: "easeInOut",
                  }}
                  className="overflow-hidden"
                >
                  <div className="border-t border-stone-200/80 p-6 sm:p-8 lg:p-10">
                    {checklistFirst && post.excerpt ? (
                      <p className="mb-5 text-base leading-relaxed text-gray-700 lg:text-lg">
                        {post.excerpt}
                      </p>
                    ) : null}

                    {/* Formatted markdown content */}
                    {post.h1 && <h4 className="mb-5 text-xl font-bold text-gray-900 sm:text-2xl">{post.h1}</h4>}
                    {post.fullContent ? (
                      <div
                        className="prose prose-lg max-w-none break-words font-normal leading-relaxed text-gray-700"
                        dangerouslySetInnerHTML={{
                          __html: formatContent(post.fullContent),
                        }}
                      />
                    ) : null}

                    {post.ctaUrl && post.ctaLabel && (
                      <a href={post.ctaUrl} target="_blank" rel="noopener noreferrer" className="my-5 inline-flex min-h-11 items-center justify-center rounded-lg bg-primary-500 px-5 py-3 font-semibold text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-500">
                        {post.ctaLabel}
                      </a>
                    )}

                    {/* Key Checklist & Verification Points */}
                    {!checklistFirst && post.items && post.items.length > 0 && (
                      <div
                        className={
                          post.fullContent
                            ? "mt-8 border-t border-stone-200/80 pt-6"
                            : ""
                        }
                      >
                        <h4 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                          <ShieldCheck className="w-5 h-5 text-primary-500" />
                          <span>{checklistTitle}</span>
                        </h4>
                        <ul>
                          {post.items.map((item) => (
                            <li
                              key={item}
                              className="flex items-center gap-2 my-2 text-gray-800"
                            >
                              <FaCheck className="md:w-7 w-5 md:h-7 h-5 shrink-0 rounded-full bg-white text-green-400 p-1 shadow-md" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Return focus to the primary toggle when closing here. */}
                    <div className="mt-8 pt-4 border-t border-stone-200/60 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => toggleStep(post.id, true)}
                        className="inline-flex items-center gap-2 text-primary-500 font-semibold hover:text-primary-600 transition-colors py-2 cursor-pointer text-sm sm:text-base"
                      >
                        <ChevronUp className="w-4 h-4" />
                        <span>Read Less</span>
                      </button>
                    </div>
                  </div>
                </Motion.div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
