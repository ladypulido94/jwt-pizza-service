const request = require("supertest");
const app = require("../service");

const testUser = { name: "pizza diner", email: "reg@test.com", password: "a" };
let testUserAuthToken;
let registerUserId;

beforeAll(async () => {
  testUser.email = Math.random().toString(36).substring(2, 12) + "@test.com";
  const registerRes = await request(app).post("/api/auth").send(testUser);
  registerUserId = registerRes.body.user.id;
  testUserAuthToken = registerRes.body.token;
  expectValidJwt(testUserAuthToken);
});

test("get user", async () => {
  const getUserRes = await request(app)
    .get("/api/user/me")
    .set("Authorization", `Bearer ${testUserAuthToken}`);
  expect(getUserRes.status).toBe(200);

  expect(getUserRes.body.name).toBe(testUser.name);
  expect(getUserRes.body.email).toBe(testUser.email);
});

test("update user", async () => {
  const updatedUser = {
    name: "pizza user",
    email: "user@test.com",
    password: "b",
  };
  updatedUser.email = Math.random().toString(36).substring(2, 12) + "@test.com";

  const updateUserRes = await request(app)
    .put(`/api/user/${registerUserId}`)
    .set("Authorization", `Bearer ${testUserAuthToken}`)
    .send(updatedUser);
  expect(updateUserRes.status).toBe(200);

  expect(updateUserRes.body.user.name).toBe(updatedUser.name);
  expect(updateUserRes.body.user.email).toBe(updatedUser.email);
});

test("delete user forbidden for a diner", async () => {
  const deleteUserRes = await request(app)
    .delete(`/api/user/${registerUserId}`)
    .set("Authorization", `Bearer ${testUserAuthToken}`);
  expect(deleteUserRes.status).toBe(403);
});

test("delete user as an admin", async () => {
  const diner = {
    name: "Pizza diner to delete",
    email: `delete${Date.now()}@test.com`,
    password: "a",
  };
  const registerRes = await request(app).post("/api/auth").send(diner);
  expect(registerRes.status).toBe(200);

  const loginRes = await request(app)
    .put("/api/auth")
    .send({ email: "a@jwt.com", password: "admin" });
  expect(loginRes.status).toBe(200);

  const deleteUserRes = await request(app)
    .delete(`/api/user/${registerRes.body.user.id}`)
    .set("Authorization", `Bearer ${loginRes.body.token}`);
  expect(deleteUserRes.status).toBe(204);

  const deletedUserLogin = await request(app).put("/api/auth").send(diner);
  expect(deletedUserLogin.status).toBe(404);

  const deletedUserSession = await request(app)
    .get("/api/user/me")
    .set("Authorization", `Bearer ${registerRes.body.token}`);
  expect(deletedUserSession.status).toBe(401);
});

test("update another user without permission", async () => {
  const registerUser = { name: "Emily", email: "test@test.com", password: "b" };
  registerUser.email =
    Math.random().toString(36).substring(2, 12) + "@test.com";
  const registerRes = await request(app).post("/api/auth").send(registerUser);
  expect(registerRes.status).toBe(200);
  const otherUserId = registerRes.body.user.id;

  const updatedUser = { ...registerUser, name: "changed name" };
  const updateUserRes = await request(app)
    .put(`/api/user/${otherUserId}`)
    .set("Authorization", `Bearer ${testUserAuthToken}`)
    .send(updatedUser);
  expect(updateUserRes.status).toBe(403);
  expect(updateUserRes.body.message).toBe("unauthorized");
});

test("list users unauthorized", async () => {
  const listUsersRes = await request(app).get("/api/user");
  expect(listUsersRes.status).toBe(401);
});

test("list users forbidden for a diner", async () => {
  const listUsersRes = await request(app)
    .get("/api/user")
    .set("Authorization", `Bearer ${testUserAuthToken}`);
  expect(listUsersRes.status).toBe(403);
});

test("list users as an admin", async () => {
  const loginRes = await request(app)
    .put("/api/auth")
    .send({ email: "a@jwt.com", password: "admin" });
  expect(loginRes.status).toBe(200);

  const listUsersRes = await request(app)
    .get("/api/user")
    .set("Authorization", `Bearer ${loginRes.body.token}`);
  expect(listUsersRes.status).toBe(200);
  expect(listUsersRes.body.users).toContainEqual({
    id: loginRes.body.user.id,
    name: loginRes.body.user.name,
    email: "a@jwt.com",
    roles: [{ role: "admin" }],
  });
});

test("list users by page", async () => {
  const loginRes = await request(app)
    .put("/api/auth")
    .send({ email: "a@jwt.com", password: "admin" });
  expect(loginRes.status).toBe(200);
  const authorization = `Bearer ${loginRes.body.token}`;

  const firstPage = await request(app)
    .get("/api/user?page=1&limit=1")
    .set("Authorization", authorization);
  expect(firstPage.status).toBe(200);
  expect(firstPage.body.users).toHaveLength(1);
  expect(firstPage.body.more).toBe(true);

  const secondPage = await request(app)
    .get("/api/user?page=2&limit=1")
    .set("Authorization", authorization);
  expect(secondPage.status).toBe(200);
  expect(secondPage.body.users).toHaveLength(1);
  expect(secondPage.body.users[0].id).not.toBe(firstPage.body.users[0].id);
});

test("list users filtered by name", async () => {
  const nameFragment = `Filter${Date.now()}`;
  const registerRes = await request(app).post("/api/auth").send({
    name: `Pizza ${nameFragment} Diner`,
    email: `${nameFragment}@test.com`,
    password: "a",
  });
  expect(registerRes.status).toBe(200);

  const loginRes = await request(app)
    .put("/api/auth")
    .send({ email: "a@jwt.com", password: "admin" });
  expect(loginRes.status).toBe(200);

  const listUsersRes = await request(app)
    .get("/api/user")
    .query({ name: `*${nameFragment}*`, limit: 1 })
    .set("Authorization", `Bearer ${loginRes.body.token}`);
  expect(listUsersRes.status).toBe(200);
  expect(listUsersRes.body).toEqual({
    users: [registerRes.body.user],
    more: false,
  });
});

function expectValidJwt(potentialJwt) {
  expect(potentialJwt).toMatch(
    /^[a-zA-Z0-9\-_]*\.[a-zA-Z0-9\-_]*\.[a-zA-Z0-9\-_]*$/,
  );
}
