import React from "react";
import { Link } from "react-router-dom";
import { LockKeyhole, ShieldCheck, Sparkles } from "lucide-react";

const ActionLink = ({ action, variant }) => {
  if (!action) return null;

  const classes =
    variant === "primary"
      ? "bg-primary-500 text-white shadow-lg shadow-primary-950/20 hover:bg-primary-400"
      : "bg-white text-slate-950 hover:bg-slate-100";
  const className = `inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:text-base ${classes}`;
  const content = <>{action.label}</>;

  if (action.to) {
    return (
      <Link to={action.to} onClick={action.onClick} className={className}>
        {content}
      </Link>
    );
  }

  return (
    <a
      href={action.href || "#"}
      onClick={action.onClick}
      target={action.target}
      rel={action.rel}
      className={className}
    >
      {content}
    </a>
  );
};

const trustIcons = [ShieldCheck, Sparkles, LockKeyhole];

/** Shared centered hero style for public pages outside the home/listing flows. */
export default function PageHero({
  backgroundImage,
  eyebrow,
  title,
  description,
  primaryAction,
  secondaryAction,
  trustItems = [],
  children,
  imageAlt = "",
  onBackgroundImageError,
  backgroundImageClassName = "",
  overlayClassName = "bg-slate-950/65",
}) {
  return (
    <section className="relative isolate flex min-h-[48vh] w-full items-center justify-center overflow-hidden bg-slate-950 text-white">
      {backgroundImage ? (
        <img
          src={backgroundImage}
          alt={imageAlt}
          aria-hidden={imageAlt ? undefined : "true"}
          className={`absolute inset-0 -z-20 h-full w-full object-cover object-center ${backgroundImageClassName}`}
          decoding="async"
          fetchpriority="high"
          onError={onBackgroundImageError}
        />
      ) : null}
      <div
        aria-hidden="true"
        className={`absolute inset-0 -z-10 ${overlayClassName}`}
      />
      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-col items-center px-4 py-10 text-center sm:px-6 sm:py-12 lg:px-8">
        {eyebrow ? (
          <div className="mb-3 inline-flex max-w-full items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-medium text-primary-600 shadow-sm sm:text-sm">
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{eyebrow}</span>
          </div>
        ) : null}
        <h1 className="max-w-4xl text-balance text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl lg:text-4xl">
          {title}
        </h1>
        {description ? (
          <div className="mt-3 max-w-3xl text-pretty text-sm leading-relaxed text-slate-100 sm:text-base lg:text-lg">
            {typeof description === "string" ? (
              <p>{description}</p>
            ) : (
              description
            )}
          </div>
        ) : null}
        {primaryAction || secondaryAction ? (
          <div className="mt-6 flex w-full flex-col justify-center gap-3 min-[420px]:w-auto min-[420px]:flex-row">
            <ActionLink action={primaryAction} variant="primary" />
            <ActionLink action={secondaryAction} variant="secondary" />
          </div>
        ) : null}
        {trustItems.length ? (
          <ul className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-slate-100 sm:mt-7 sm:gap-x-8 sm:text-sm">
            {trustItems.map((item, index) => {
              const Icon = item.icon || trustIcons[index % trustIcons.length];
              return (
                <li key={item.label} className="inline-flex items-center gap-2">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${item.iconClassName || "text-primary-400"}`}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </li>
              );
            })}
          </ul>
        ) : null}
        {children ? <div className="mt-6 w-full">{children}</div> : null}
      </div>
    </section>
  );
}
