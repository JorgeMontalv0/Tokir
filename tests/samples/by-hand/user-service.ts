interface User {
  id: number;
  name: string;
  email?: string;
}

async function getUser(id: number): Promise<User> {
  const u = await db.find(id).catch((cause) => {
    throw new Error("NotFound", { cause });
  });
  if (!u) throw new Error("NotFound");
  return u;
}
