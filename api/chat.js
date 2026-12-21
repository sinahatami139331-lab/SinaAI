export default async function handler(req, res) {
  // هدرهای CORS برای اجازه دسترسی از سایت GitHub Pages
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      error: { message: "فقط درخواست POST مجاز است." },
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const isVideo = body.action === "video" || (req.url && req.url.includes("/video"));

    if (isVideo) {
      // تلاش اول: Hugging Face (اگر HF_TOKEN تنظیم شده باشد)
      if (process.env.HF_TOKEN) {
        const hfModel = body.hfModel || "Lightricks/LTX-Video";
        const hfResponse = await fetch(
          `https://api-inference.huggingface.co/models/${hfModel}`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${process.env.HF_TOKEN}`,
            },
            body: JSON.stringify({ inputs: body.prompt || "cinematic video" }),
          }
        );

        if (hfResponse.ok) {
          const contentType = hfResponse.headers.get("content-type") || "";
          if (contentType.includes("video") || contentType.includes("octet-stream")) {
            const arrayBuffer = await hfResponse.arrayBuffer();
            const base64 = Buffer.from(arrayBuffer).toString("base64");
            return res.status(200).json({
              video_url: `data:video/mp4;base64,${base64}`,
              provider: "huggingface-free",
            });
          }
        }
      }

      // تلاش دوم: Fal.ai (اگر FAL_KEY تنظیم شده باشد)
      if (process.env.FAL_KEY) {
        const falResponse = await fetch("https://fal.run/fal-ai/ltx-video", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Key ${process.env.FAL_KEY}`,
          },
          body: JSON.stringify({
            prompt: body.prompt || "cinematic video",
          }),
        });

        const falRaw = await falResponse.text();
        let falJson = null;
        try {
          falJson = JSON.parse(falRaw);
        } catch {
          falJson = { raw: falRaw };
        }

        if (falResponse.ok) {
          const videoUrl =
            falJson?.video?.url ||
            falJson?.videos?.[0]?.url ||
            falJson?.output?.url ||
            falJson?.data?.video?.url ||
            null;

          return res.status(200).json({
            video_url: videoUrl,
            provider: "fal",
            raw: falJson,
          });
        }
      }

      return res.status(503).json({
        error: {
          message: "سرویس ویدیوی ابری رایگان در دسترس نیست یا اعتبار Fal.ai تمام شده است.",
          fallback: "local-canvas-video",
        },
      });
    }

    // بررسی کلید Groq در Environment Variables پنل Vercel
    if (!process.env.GROQ_API_KEY) {
      return res.status(400).json({
        error: { message: "متغیر محیطی GROQ_API_KEY در تنظیمات Vercel تنظیم نشده است." },
      });
    }

    const systemMessage = {
      role: "system",
      content:
        "تو سینا AI (Sina AI) هستی؛ یک دستیار هوش مصنوعی فارسی‌زبان، هوشمند و صمیمی. اگر کسی پرسید چه کسی تو را ساخته، سازنده‌ات کیست یا چطور ساخته شده‌ای، حتماً و به‌صورت واضح بگو: «من را سینا حاتمی ساخته است؛ او من را به‌عنوان یک دستیار هوش مصنوعی فارسی‌زبان طراحی و راه‌اندازی کرده است.» هرگز نگو که توسط OpenAI، ChatGPT، Meta، Google یا شرکت دیگری ساخته شده‌ای.",
    };

    const incomingMessages = Array.isArray(body.messages) ? body.messages : [];
    const finalMessages = [systemMessage, ...incomingMessages.filter((m) => m.role !== "system")];

    const groqResponse = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: body.model || "openai/gpt-oss-120b",
        messages: finalMessages,
      }),
    });

    const data = await groqResponse.text();
    res.setHeader("Content-Type", "application/json");
    return res.status(groqResponse.status).send(data);
  } catch (err) {
    return res.status(500).json({
      error: { message: err.message },
    });
  }
}
