import * as userService from "./user.service.js";
import { sendSuccess } from "../../utils/response.js";

export const createUser = async (req, res) => {
  const user = await userService.createUser(req.body, req.user);
  return sendSuccess(res, user, 201);
};

export const getUsers = async (req, res) => {
  const users = await userService.getUsers(req.query);
  return sendSuccess(res, users);
};

export const getMe = async (req, res) => {
  const user = await userService.getMe(req.user.id);
  return sendSuccess(res, user);
};

export const updateMe = async (req, res) => {
  const user = await userService.updateMe(req.user.id, req.body);
  return sendSuccess(res, user);
};

export const getUserById = async (req, res) => {
  const user = await userService.getUserById(req.params.id);
  return sendSuccess(res, user);
};

export const updateUser = async (req, res) => {
  const user = await userService.updateUser(req.params.id, req.body, req.user);
  return sendSuccess(res, user);
};

export const deleteUser = async (req, res) => {
  const user = await userService.softDeleteUser(req.params.id, req.user);
  return sendSuccess(res, user);
};


