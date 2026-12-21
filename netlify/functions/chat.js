export default async (req) => {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ error: { message: "فقط درخواست POST مجاز است." } }),
      { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  try {
    const body = await req.json();
    const isVideo = body.action === "video" || req.url.includes("/video");

    if (isVideo) {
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
            return new Response(
              JSON.stringify({
                video_url: `data:video/mp4;base64,${base64}`,
                provider: "huggingface-free",
              }),
              { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
        }
      }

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

          return new Response(
            JSON.stringify({ video_url: videoUrl, provider: "fal", raw: falJson }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }

      return new Response(
        JSON.stringify({
          error: {
            message: "سرویس ویدیوی ابری رایگان در دسترس نیست یا اعتبار Fal.ai تمام شده است.",
            fallback: "local-canvas-video",
          },
        }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!process.env.GROQ_API_KEY) {
      return new Response(
        JSON.stringify({
          error: { message: "متغیر محیطی GROQ_API_KEY در تنظیمات Netlify تنظیم نشده است." },
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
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
    return new Response(data, {
      status: groqResponse.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: { message: err.message } }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
};
