"use client";
// Browser side of "paste a page or drop a saved page": HTML -> visible text, account numbers stripped before sending.
import { redactForModel } from "../redact";

export function fileText(content: string): string {
  if (!/^\s*(<!--[\s\S]*?-->\s*)?(<!doctype html|<html|<head|<body|<div|<table)/i.test(content)) return content;
  const d = new DOMParser().parseFromString(content, "text/html"); // parsed, never attached: no scripts run
  d.querySelectorAll("script,style,noscript,svg,template,iframe").forEach((e) => e.remove());
  d.querySelectorAll("br,p,div,tr,li,h1,h2,h3,h4,section,article,header").forEach((e) => e.append("\n"));
  d.querySelectorAll("td,th,span").forEach((e) => e.append(" "));
  return (d.body.textContent ?? "").replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n\s*/g, "\n").trim();
}

export const prepareText = (content: string) => redactForModel(fileText(content)).trim();

/** Copies the visible text of the current page (long numbers masked) to the clipboard. Runs only when the user clicks it. */
export const BOOKMARKLET =
  "javascript:(function(){var t=document.body.innerText.replace(/\\d(?:[ -]?\\d){8,}/g,function(m){return '****'+m.replace(/\\D/g,'').slice(-4)});var f=function(){window.prompt('Copy this text, then paste it into Khagna',t)};navigator.clipboard?navigator.clipboard.writeText(t).then(function(){alert('Copied '+t.length+' characters. Paste them into Khagna.')},f):f()})()";
