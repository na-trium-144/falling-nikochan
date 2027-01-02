import {
  reportPopularCharts,
  checkNewCharts,
  reportToDiscord,
} from "@falling-nikochan/route";

try {
  await reportPopularCharts(process.env);
} catch (e) {
  await reportToDiscord(
    process.env,
    "Uncaught exception in reportPopularCharts():\n" + String(e)
  );
}
try {
  await checkNewCharts(process.env);
} catch (e) {
  await reportToDiscord(
    process.env,
    "Uncaught exception in checkNewCharts():\n" + String(e)
  );
}
