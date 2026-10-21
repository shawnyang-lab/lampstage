# LAMP-C25 Report — gpt-image-2 edits 接口调研

生成时间：2026-06-27T02:51:06.056Z

## 测试素材
- 房间底图：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\apps\web\public\scene-refs\living_no_lamp.jpg`
- 灯具参考：`C:\tmp\lamp-c5-correct-source-three-white-pendants.png`
- mask：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\tasks\LAMP-C25-mask.png`

## 调用结果
| 测试 | HTTP | 耗时(ms) | 返回图片 | 结论 | usage |
| --- | ---: | ---: | --- | --- | --- |
| test1_room_only | 403 | 4179 | 否 | 失败/不支持 | - |
| test2_prompt_lamp | 403 | 3972 | 否 | 失败/不支持 | - |
| test3a_mask | 403 | 699 | 否 | 失败/不支持 | - |
| test3b_reference_image | 403 | 722 | 否 | 失败/不支持 | - |
| test3c_image_array | 403 | 548 | 否 | 失败/不支持 | - |
| test3d_image_array_data_url | 403 | 470 | 否 | 失败/不支持 | - |

## 多图支持结论
- test3a_mask: HTTP 403; 未返回图片；错误：{"error":{"message":"该令牌无权访问模型 gpt-image-1 (request id: 20260627105105388219055H2gw8iU4)","type":"new_api_error"}}
- test3b_reference_image: HTTP 403; 未返回图片；错误：{"error":{"message":"该令牌无权访问模型 gpt-image-1 (request id: 20260627105106119225447FN0mmxtk)","type":"new_api_error"}}
- test3c_image_array: HTTP 403; 未返回图片；错误：{"error":{"message":"该令牌无权访问模型 gpt-image-1 (request id: 20260627105106649508426BeNnmmy6)","type":"new_api_error"}}
- test3d_image_array_data_url: HTTP 403; 未返回图片；错误：{"error":{"message":"该令牌无权访问模型 gpt-image-1 (request id: 20260627105107136215308rhYDSTB0)","type":"new_api_error"}}

## 产品保真度与 Gemini 对比
edits 未返回图片，无法做视觉保真度与 Gemini 对比。

## 初步建议
不建议切换。当前 yunwu edits JSON 通路未拿到图片，先保留 Gemini 单图法。 
