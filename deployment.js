import express from "express";
import http from "http";
import path from "node:path";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { Server } from "socket.io";

dotenv.config();

const app = express();

app.use(express.json());

const server = http.createServer(app);

const io = new Server(server);

const onlineUsers = {};


// ------------------ MongoDB ------------------

const connectDB = async () => {
    try {

        await mongoose.connect(
            process.env.MONGO_URI
        );

        console.log(
            "✅ MongoDB Atlas Connected"
        );

    }
    catch (error) {

        console.log(error);

    }
};


// ------------------ Schema ------------------

const userSchema = new mongoose.Schema({
    username: String,
    email: String,
    password: String
});

const User =
    mongoose.model(
        "User",
        userSchema
    );


// ------------------ Frontend ------------------

app.get("/", (req, res) => {

    res.sendFile(
        path.join(
            process.cwd(),
            "public",
            "index.html"
        )
    );

});


// ------------------ Register ------------------

app.post(
    "/register",
    async (req, res) => {

        try {

            const {
                username,
                email,
                password
            } = req.body;

            const userExists =
                await User.findOne({
                    email
                });

            if (userExists) {

                return res.json({
                    message:
                        "User Already Exists"
                });

            }

            const hashedPassword =
                await bcrypt.hash(
                    password,
                    10
                );

            const user =
                await User.create({
                    username,
                    email,
                    password:
                        hashedPassword
                });

            res.json({
                message:
                    "Registered Successfully",
                user
            });

        }
        catch (error) {

            res.status(500).json({
                message:
                    error.message
            });

        }

    }
);


// ------------------ Login ------------------

app.post(
    "/login",
    async (req, res) => {

        try {

            const {
                email,
                password
            } = req.body;

            const user =
                await User.findOne({
                    email
                });

            if (!user) {

                return res.json({
                    message:
                        "User Not Found"
                });

            }

            const isMatch =
                await bcrypt.compare(
                    password,
                    user.password
                );

            if (!isMatch) {

                return res.json({
                    message:
                        "Invalid Credentials"
                });

            }

            const token =
                jwt.sign(
                    {
                        id: user._id,
                        username:
                            user.username,
                        email:
                            user.email
                    },
                    process.env.JWT_SECRET,
                    {
                        expiresIn:
                            "1h"
                    }
                );

            res.json({
                message:
                    "Login Success",
                token
            });

        }
        catch (error) {

            res.status(500).json({
                message:
                    error.message
            });

        }

    }
);


app.get("/all-users", async (req, res) => {
    try {

        const users = await User.find();

        // console.log(users);

        res.json(users);

    } catch (error) {

        console.log(error);

        res.status(500).json({
            message: error.message
        });

    }
});

// ------------------ Socket Middleware ------------------

io.use(
    (socket, next) => {

        try {

            const token =
                socket.handshake
                    .auth
                    .token;

            const decoded =
                jwt.verify(
                    token,
                    process.env.JWT_SECRET
                );

            socket.user =
                decoded;

            next();

        }
        catch (error) {

            next(
                new Error(
                    "Unauthorized"
                )
            );

        }

    }
);


// ------------------ Socket Connection ------------------

io.on(
    "connection",
    (socket) => {

        console.log(
            `✅ ${socket.user.username} Connected`
        );

        // JOIN ROOM

        socket.on(
            "joinRoom",
            ({ room }) => {

                socket.room = room;

                socket.join(room);

                onlineUsers[socket.id] = {
                    username:
                        socket.user.username,
                    room
                };

                const roomUsers =
                    Object.values(
                        onlineUsers
                    )
                        .filter(
                            user =>
                                user.room === room
                        )
                        .map(
                            user =>
                                user.username
                        );

                io.to(room).emit(
                    "updateUsers",
                    roomUsers
                );

                io.to(room).emit(
                    "notification",
                    `${socket.user.username} joined ${room}`
                );

            }
        );


        // SEND MESSAGE

        socket.on(
            "sendMessage",
            ({ room, message }) => {

                io.to(room).emit(
                    "receiveMessage",
                    {
                        username:
                            socket.user.username,
                        message
                    }
                );

            }
        );


        // TYPING

        socket.on(
            "typing",
            ({ room }) => {

                socket
                    .to(room)
                    .emit(
                        "showTyping",
                        `${socket.user.username} is typing...`
                    );

            }
        );


        // COMMON FUNCTION

        const removeUserFromRoom =
            () => {

                if (
                    !socket.room
                )
                    return;

                delete onlineUsers[
                    socket.id
                ];

                const roomUsers =
                    Object.values(
                        onlineUsers
                    )
                        .filter(
                            user =>
                                user.room ===
                                socket.room
                        )
                        .map(
                            user =>
                                user.username
                        );

                io.to(
                    socket.room
                ).emit(
                    "updateUsers",
                    roomUsers
                );

                io.to(
                    socket.room
                ).emit(
                    "userLeft",
                    `${socket.user.username} left ${socket.room}`
                );

            };


        // LEAVE ROOM

        socket.on(
            "leaveRoom",
            () => {

                socket.leave(
                    socket.room
                );

                removeUserFromRoom();

            }
        );


        // DISCONNECT

        socket.on(
            "disconnect",
            () => {

                removeUserFromRoom();

                console.log(
                    `${socket.user.username} Disconnected`
                );

            }
        );

    }
);


// ------------------ Start ------------------

const startServer = async () => {

    await connectDB();

    server.listen(
        process.env.PORT,
        () => {

            console.log(
                `🚀 Running On Port ${process.env.PORT}`
            );

        }
    );

};

startServer();