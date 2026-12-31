# ENG-COS · Optisensus 存储桶 CAM 策略

这是脱敏模板。使用前将全部 `<APPID>` 替换为核准的桶所属账号 APPID。

适用于上海地域的 `optisensus-<APPID>`。这份策略沿用现有账号的操作清单，只调整三项权限的资源范围。应用前先核对账号和桶名，保存当前策略副本。

| 授权范围 | 用途 |
| --- | --- |
| 第一条 `recordings/*` | 保留原目录限制和其余操作。其他桶级操作能否生效需单独核验。 |
| 第二条 指定桶 `/*` | 读取和更新整个桶的 CORS 规则，读取版本控制状态。不会授予其他目录的对象读写、删除权限或修改版本控制的权限。 |

## 完整策略

```json
{
  "statement": [
    {
      "action": [
        "cos:DescribeCosInfoByUrl",
        "cos:DescribeJob",
        "cos:DescribeLHPackages",
        "cos:DescribeMigrateInfo",
        "cos:DescribeTopBucketStat",
        "cos:DescribeUinDayStat",
        "cos:DescribeUinMonthStat",
        "cos:GetBucketAccessMonitor",
        "cos:GetBucketBandwidthQuota",
        "cos:GetBucketInventory",
        "cos:GetBucketInventoryJob",
        "cos:GetBucketLifecycle",
        "cos:GetBucketLocation",
        "cos:GetBucketLoggingAnalysis",
        "cos:GetBucketNotification",
        "cos:GetBucketObjectLock",
        "cos:GetBucketObjectVersions",
        "cos:GetBucketOrigin",
        "cos:GetBucketPolicy",
        "cos:GetBucketReferer",
        "cos:GetBucketResponseControl",
        "cos:GetBucketTagging",
        "cos:GetBucketWebsite",
        "cos:GetObject",
        "cos:GetObjectLegalHold",
        "cos:GetObjectRetention",
        "cos:GetObjectTagging",
        "cos:GetSymlink",
        "cos:GetVectorBucket",
        "cos:GetVectorBucketPolicy",
        "cos:GetVectorIndex",
        "cos:GetVectors",
        "cos:HeadBucket",
        "cos:HeadObject",
        "cos:ListJobs",
        "cos:ListMultipartUploads",
        "cos:ListParts",
        "cos:OptionsObject",
        "cos:QueryVectors",
        "cos:AbortMultipartUpload",
        "cos:AppendObject",
        "cos:CompleteMultipartUpload",
        "cos:CreateAutoBackup",
        "cos:CreateInstantBackup",
        "cos:CreateJob",
        "cos:CreateMigrateUser",
        "cos:CreateMounting",
        "cos:InitiateMultipartUpload",
        "cos:PostBucketInventory",
        "cos:PostObject",
        "cos:PostObjectRestore",
        "cos:PutObject",
        "cos:PutObjectCopy",
        "cos:UploadPart",
        "cos:UploadPartCopy",
        "cos:DescribeBucketList",
        "cos:GetService"
      ],
      "effect": "allow",
      "resource": [
        "qcs::cos::uid/<APPID>:optisensus-<APPID>/recordings/*"
      ]
    },
    {
      "action": [
        "cos:GetBucketCORS",
        "cos:PutBucketCORS",
        "cos:GetBucketVersioning"
      ],
      "effect": "allow",
      "resource": [
        "qcs::cos:ap-shanghai:uid/<APPID>:optisensus-<APPID>/*"
      ]
    }
  ],
  "version": "2.0"
}
```

## 应用与核验

1. 在[腾讯云访问管理](https://console.cloud.tencent.com/cam/policy)核对策略关联的身份。中台运行身份需要读取 CORS 和版本状态。若由管理员单独维护跨域规则，可将 `cos:PutBucketCORS` 仅授予管理员。
2. 用中台身份读取桶的 CORS 规则和版本状态。中台直传要求桶从未开启版本控制，暂停状态也会被拒绝。授予查询权限不会更改桶状态。
3. 更新 CORS 前先备份整套规则。保存会覆盖原配置，须核对同桶其他应用的来源。当前中台要求来源与 `PLATFORM_COS_DIRECT_ORIGINS` 一致，允许 `PUT`、`Content-Type` 和 `x-cos-forbid-overwrite`，拒绝通配符。
4. 开启直传前另验临时授权、对象读写和分片清理。原策略未列出 `cos:DeleteObject`，本次未补授。用实际前端来源验证浏览器预检、直传和确认，代理上传成功只证明代理路径可用。

参阅[腾讯云 COS API 授权策略使用指引](https://cloud.tencent.com/document/practice/436/31923)、[版本状态说明](https://cloud.tencent.com/document/api/436/19888)和[项目 ENG-COS 验收记录](../.scratch/delivery/evidence/ENG-COS.md)。
