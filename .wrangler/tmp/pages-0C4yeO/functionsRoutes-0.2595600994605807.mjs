import { onRequestPost as __api_items__id__withdraw_index_js_onRequestPost } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\items\\[id]\\withdraw\\index.js"
import { onRequestGet as __api_export_sheets_js_onRequestGet } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\export\\sheets.js"
import { onRequestPost as __api_export_sheets_js_onRequestPost } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\export\\sheets.js"
import { onRequestGet as __api_history_summary_js_onRequestGet } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\history\\summary.js"
import { onRequestGet as __api_items_lookup_js_onRequestGet } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\items\\lookup.js"
import { onRequestDelete as __api_history__id__js_onRequestDelete } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\history\\[id].js"
import { onRequestGet as __api_history__id__js_onRequestGet } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\history\\[id].js"
import { onRequestDelete as __api_items__id__index_js_onRequestDelete } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\items\\[id]\\index.js"
import { onRequestGet as __api_items__id__index_js_onRequestGet } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\items\\[id]\\index.js"
import { onRequestPut as __api_items__id__index_js_onRequestPut } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\items\\[id]\\index.js"
import { onRequestDelete as __api_weekly__id__js_onRequestDelete } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\weekly\\[id].js"
import { onRequestPut as __api_weekly__id__js_onRequestPut } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\weekly\\[id].js"
import { onRequestGet as __api_history_index_js_onRequestGet } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\history\\index.js"
import { onRequestGet as __api_items_index_js_onRequestGet } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\items\\index.js"
import { onRequestPost as __api_items_index_js_onRequestPost } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\items\\index.js"
import { onRequestGet as __api_weekly_index_js_onRequestGet } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\weekly\\index.js"
import { onRequestPost as __api_weekly_index_js_onRequestPost } from "C:\\Users\\vapaz\\Desktop\\v3\\GITV4\\functions\\api\\weekly\\index.js"

export const routes = [
    {
      routePath: "/api/items/:id/withdraw",
      mountPath: "/api/items/:id/withdraw",
      method: "POST",
      middlewares: [],
      modules: [__api_items__id__withdraw_index_js_onRequestPost],
    },
  {
      routePath: "/api/export/sheets",
      mountPath: "/api/export",
      method: "GET",
      middlewares: [],
      modules: [__api_export_sheets_js_onRequestGet],
    },
  {
      routePath: "/api/export/sheets",
      mountPath: "/api/export",
      method: "POST",
      middlewares: [],
      modules: [__api_export_sheets_js_onRequestPost],
    },
  {
      routePath: "/api/history/summary",
      mountPath: "/api/history",
      method: "GET",
      middlewares: [],
      modules: [__api_history_summary_js_onRequestGet],
    },
  {
      routePath: "/api/items/lookup",
      mountPath: "/api/items",
      method: "GET",
      middlewares: [],
      modules: [__api_items_lookup_js_onRequestGet],
    },
  {
      routePath: "/api/history/:id",
      mountPath: "/api/history",
      method: "DELETE",
      middlewares: [],
      modules: [__api_history__id__js_onRequestDelete],
    },
  {
      routePath: "/api/history/:id",
      mountPath: "/api/history",
      method: "GET",
      middlewares: [],
      modules: [__api_history__id__js_onRequestGet],
    },
  {
      routePath: "/api/items/:id",
      mountPath: "/api/items/:id",
      method: "DELETE",
      middlewares: [],
      modules: [__api_items__id__index_js_onRequestDelete],
    },
  {
      routePath: "/api/items/:id",
      mountPath: "/api/items/:id",
      method: "GET",
      middlewares: [],
      modules: [__api_items__id__index_js_onRequestGet],
    },
  {
      routePath: "/api/items/:id",
      mountPath: "/api/items/:id",
      method: "PUT",
      middlewares: [],
      modules: [__api_items__id__index_js_onRequestPut],
    },
  {
      routePath: "/api/weekly/:id",
      mountPath: "/api/weekly",
      method: "DELETE",
      middlewares: [],
      modules: [__api_weekly__id__js_onRequestDelete],
    },
  {
      routePath: "/api/weekly/:id",
      mountPath: "/api/weekly",
      method: "PUT",
      middlewares: [],
      modules: [__api_weekly__id__js_onRequestPut],
    },
  {
      routePath: "/api/history",
      mountPath: "/api/history",
      method: "GET",
      middlewares: [],
      modules: [__api_history_index_js_onRequestGet],
    },
  {
      routePath: "/api/items",
      mountPath: "/api/items",
      method: "GET",
      middlewares: [],
      modules: [__api_items_index_js_onRequestGet],
    },
  {
      routePath: "/api/items",
      mountPath: "/api/items",
      method: "POST",
      middlewares: [],
      modules: [__api_items_index_js_onRequestPost],
    },
  {
      routePath: "/api/weekly",
      mountPath: "/api/weekly",
      method: "GET",
      middlewares: [],
      modules: [__api_weekly_index_js_onRequestGet],
    },
  {
      routePath: "/api/weekly",
      mountPath: "/api/weekly",
      method: "POST",
      middlewares: [],
      modules: [__api_weekly_index_js_onRequestPost],
    },
  ]