// Saved web page -> its visible text (server side; the page also does this in the browser).
import * as cheerio from "cheerio";

export function htmlToText(input: string): string {
  if (!/^\s*(<!doctype html|<html|<head|<body|<div|<table)/i.test(input)) return input;
  const $ = cheerio.load(input);
  $("script,style,noscript,svg,template,iframe,head").remove();
  $("br,p,div,tr,li,h1,h2,h3,h4,section,article,header").append("\n");
  $("td,th,span").append(" ");
  return $.root().text().replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n[\s]*/g, "\n").trim();
}
