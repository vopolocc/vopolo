# AgentForge Docker 镜像
FROM node:20-alpine

WORKDIR /app

# 复制依赖文件
COPY agent-forge-server/package*.json ./

# 安装依赖
RUN npm ci --only=production && npm cache clean --force

# 安装速率限制
RUN npm install express-rate-limit --save

# 复制源码
COPY agent-forge-server/server.js ./
COPY agent-forge-ui.html /app/

# 暴露端口
EXPOSE 3210

# 健康检查
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3210/health || exit 1

# 启动
CMD ["node", "server.js"]
