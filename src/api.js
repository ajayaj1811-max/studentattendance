
export async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = localStorage.getItem("att_token");

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  const base = import.meta.env.VITE_API_BASE_URL || "";

  const response = await fetch(base + "/api" + url, {
    ...options,
    headers
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }

  return data;
}

export const post = body => ({
  method: "POST",
  body: JSON.stringify(body)
});

export const put = body => ({
  method: "PUT",
  body: JSON.stringify(body)
});
